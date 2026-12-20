import * as vscode from 'vscode';
import * as path from 'node:path';
import type { TrueForge } from '@truefoundry/trueforge-sdk';
import type { CartographConfig } from '../config';
import type { Overlay } from '../changeset/overlay';
import type { Atlas } from '../atlas/atlas';
import { ModelRelay, RelayExhaustedError } from '../trueforge/relay';
import { runTurn } from '../trueforge/turnRunner';
import { retarget, type AgentFile } from '../trueforge/bootstrap';
import type { TrueForgeRest } from '../trueforge/rest';
import { ReviewHub, type FileReview } from './review';
import { markReviewed } from './reviewed';
import { partialStringField, proposalFromText } from './partialJson';
import { buildInlineMessage } from './prompt';
import { pickInstruction } from '../demo';
import { runInShadow, pytestSummary, shellQuote } from '../changeset/shadow';

/**
 * Task A: select → ⌘⇧I → instruction → streamed diff in the editor → per-hunk accept/reject.
 * The diff opens immediately and fills in as the model streams the propose_edit arguments.
 * TrueForge's approval pause on propose_edit holds the turn while the user reviews.
 */
export class InlineController {
  private abort?: AbortController;
  private readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1000);

  constructor(
    private readonly root: string,
    private readonly client: TrueForge,
    private readonly rest: TrueForgeRest,
    private readonly cfg: CartographConfig,
    private readonly relay: ModelRelay,
    private readonly overlay: Overlay,
    private readonly atlas: Atlas,
    private readonly hub: ReviewHub,
    private readonly agentFile: () => AgentFile | undefined,
  ) {
    this.status.command = 'cartograph.cancel';
  }

  get busy(): boolean { return !!this.abort; }
  cancel(): boolean { if (!this.abort) return false; this.abort.abort(); return true; }

  async run(editor = vscode.window.activeTextEditor): Promise<void> {
    if (!editor || this.abort) return;
    const file = this.agentFile();
    if (!file) { void vscode.window.showErrorMessage('Cartograph: TrueForge is not connected. Start it with scripts/start-trueforge.sh, then run "Cartograph: Reconnect".'); return; }

    const doc = editor.document;
    const rel = path.relative(this.root, doc.uri.fsPath);
    const region = this.regionFor(editor);
    const original = doc.getText();
    const lines = original.split('\n');
    const selected = lines.slice(region.start, region.end).join('\n');
    if (!selected.trim()) { void vscode.window.showInformationMessage('Cartograph: select some code first.'); return; }

    const instruction = await pickInstruction(`Cartograph · edit ${path.basename(rel)} lines ${region.start + 1}–${region.end}`);
    if (!instruction?.trim()) return;

    // Highlight the locked region so it is obvious what may change.
    editor.selection = new vscode.Selection(region.start, 0, region.end - 1, lines[region.end - 1]?.length ?? 0);
    const review = this.hub.open(doc.uri, original, region);
    review.setRegion(selected);
    await this.hub.show(review, `Cartograph ✎ ${path.basename(rel)} (proposed)`);

    this.abort = new AbortController();
    void vscode.commands.executeCommand('setContext', 'cartograph.generating', true);
    const started = Date.now();
    let proposed = false;
    let userDecided = false;
    let reply = '';

    try {
      const message = this.buildMessage(rel, region, selected, instruction);
      await this.relay.run(async (model, signal) => {
        this.setStatus(`$(sync~spin) Cartograph · ${short(model)} is writing… (Esc to stop)`);
        review.streaming = true;
        review.setRegion(selected);
        reply = '';
        proposed = false;
        const agent = model === this.cfg.chain[0] ? { name: file.name } : retarget(file, model, this.cfg.modelParams?.[model]);
        try {
          return await runTurn(this.client, this.rest, agent, message, {
            onText: chunk => { reply += chunk; const text = proposalFromText(reply + '\n```'); if (text !== undefined && !proposed) review.setRegion(text); },
            onEvent: (_ev, merged) => {
              const call = (merged as { toolCalls?: { function?: { name?: string; arguments?: string } }[] } | undefined)?.toolCalls?.find(c => /"new_text"/.test(c.function?.arguments ?? ''));
              const partial = call?.function?.arguments && partialStringField(call.function.arguments, 'new_text');
              if (partial !== undefined) review.setRegion(partial);
            },
            onApproval: async calls => {
              const out = [];
              for (const c of calls) {
                const args = (c.args ?? {}) as { path?: string; old_text?: string; new_text?: string };
                if (!/propose_edit/.test(c.toolName)) { out.push({ toolCallId: c.toolCallId, threadId: c.threadId, allow: true }); continue; }
                if (args.path && path.normalize(args.path) !== path.normalize(rel) && path.basename(args.path) !== path.basename(rel)) {
                  out.push({ toolCallId: c.toolCallId, threadId: c.threadId, allow: false, reason: `Inline edits are limited to ${rel} lines ${region.start + 1}-${region.end}.` });
                  continue;
                }
                proposed = true;
                // Scope lock: whatever old_text the model quoted, the replacement covers exactly the selection.
                review.setRegion(args.new_text ?? selected);
                const decision = await this.review(review, model, started);
                userDecided = true;
                markReviewed(args.path ?? rel, args.old_text ?? '', decision);
                out.push({ toolCallId: c.toolCallId, threadId: c.threadId, allow: !decision.startsWith('User rejected'), reason: decision });
              }
              return out;
            },
          }, { signal, firstTokenTimeoutMs: this.cfg.relay.firstTokenTimeoutMs });
        } catch (err) {
          // The edit is already reviewed and saved (or rejected). Only the model's closing remark failed,
          // so there is nothing to relay and nothing to report as an error.
          if (userDecided && !signal.aborted) return undefined;
          if (userDecided) throw Object.assign(err as Error, { noRelay: true });
          throw err;
        }
      }, e => {
        if (e.kind === 'backoff') this.setStatus(`$(warning) ${e.reason.slice(0, 60)} · retrying`);
        if (e.kind === 'relayed') void vscode.window.showWarningMessage(`Cartograph: ${short(e.from)} failed (${e.reason.split(': ').slice(1).join(': ').slice(0, 80)}). Switched to ${short(e.to)} automatically.`);
      }, this.abort.signal);

      // Models that reply with a code block instead of calling the tool still get a reviewable diff.
      if (!proposed) {
        const text = proposalFromText(reply);
        if (text !== undefined) { review.setRegion(text); await this.review(review, 'reply', started); }
        else { await review.discard(); void vscode.window.showInformationMessage(`Cartograph: the model did not propose an edit.${reply ? ' It said: ' + reply.slice(0, 160) : ''}`); }
      }
    } catch (err) {
      await review.discard();
      const cancelled = this.abort?.signal.aborted || (err as Error).name === 'AbortError';
      if (cancelled) void vscode.window.showInformationMessage('Cartograph: stopped. Your file was not changed.');
      else void vscode.window.showErrorMessage(err instanceof RelayExhaustedError
        ? `Cartograph: every configured model failed, so nothing was changed.\n${err.reasons.join('\n')}`
        : `Cartograph: ${(err as Error).message.split('\n')[0]} Your file was not changed.`);
    } finally {
      this.overlay.clear();
      this.abort = undefined;
      this.status.hide();
      void vscode.commands.executeCommand('setContext', 'cartograph.generating', false);
    }
  }

  /** Stops streaming, waits for the user's per-hunk decisions, returns a summary for the agent. */
  private async review(review: FileReview, model: string, started: number): Promise<string> {
    review.streaming = false;
    this.hub.changed(review);
    void this.verify(review);
    this.setStatus(`$(diff) Review ${review.hunks.length} hunk(s) · ${short(model)} · ${((Date.now() - started) / 1000).toFixed(1)}s`);
    const outcome = await Promise.race([
      review.done,
      new Promise<'discarded'>(resolve => this.abort?.signal.addEventListener('abort', () => resolve('discarded'), { once: true })),
    ]);
    if (outcome === 'discarded') { await review.discard(); return 'User rejected every hunk; the file is unchanged. Do not retry.'; }
    void vscode.window.showInformationMessage(`Cartograph: applied ${outcome.applied} of ${outcome.total} hunk(s) to ${review.file}. Undo with ⌘Z or "Cartograph: Undo Last Applied Changeset".`);
    return `User reviewed the edit in the editor: applied ${outcome.applied} of ${outcome.total} hunks${outcome.rejected ? `, rejected ${outcome.rejected}` : ''}. It is already saved; do not retry.`;
  }

  /**
   * Shadow verification: run the tests paired with this file (filtered to the edited symbols) on a
   * throwaway copy that has the proposal applied. Never blocks the review; the badge updates when done.
   */
  private async verify(review: FileReview): Promise<void> {
    const rel = path.relative(this.root, review.uri.fsPath);
    const tests = rel.endsWith('.py') && this.atlas.ready ? this.atlas.pairedTests(rel) : [];
    if (!tests.length || !review.hunks.length) { review.verdict = { state: 'none', text: '' }; return; }
    const names = this.atlas.symbolsIn(rel, review.region.start + 1, review.region.end).map(n => n.split('.').pop()!).filter(n => /^\w+$/.test(n));
    const python = vscode.workspace.getConfiguration('cartograph').get<string>('pythonCommand', 'python3');
    const filter = names.length ? ` -k "${names.join(' or ')}"` : '';
    const cmd = `${python} -m pytest ${tests.map(t => shellQuote(`./${t}`)).join(' ')} -q -p no:cacheprovider${filter}`;
    review.verdict = { state: 'running', text: `Running ${path.basename(tests[0])}${filter ? ` (${names.join(', ')})` : ''} in shadow…` };
    this.hub.changed(review);
    const r = await runInShadow(this.root, [{ path: rel, content: review.proposedText() }], cmd, { timeoutMs: 90_000 });
    lastShadowOutput = `$ ${cmd}\n\n${r.output}`;
    const summary = pytestSummary(r.output) ?? (r.timedOut ? 'timed out' : `exit ${r.exitCode}`);
    const noTests = /no tests ran|deselected/.test(summary) && !/passed|failed/.test(summary);
    review.verdict = noTests ? { state: 'none', text: '' }
      : r.exitCode === 0 ? { state: 'pass', text: `Shadow tests: ${summary}` }
      : { state: 'fail', text: `Shadow tests: ${summary}. Review carefully` };
    this.hub.changed(review);
  }

  private regionFor(editor: vscode.TextEditor): { start: number; end: number } {
    const sel = editor.selection;
    if (!sel.isEmpty) {
      const end = sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line : sel.end.line + 1;
      return { start: sel.start.line, end };
    }
    // No selection: use the enclosing function/class from the Atlas outline.
    const rel = path.relative(this.root, editor.document.uri.fsPath);
    const line = sel.active.line + 1;
    const sym = this.atlas.symbolAt(rel, line);
    return sym ? { start: sym.startLine - 1, end: sym.endLine } : { start: sel.active.line, end: sel.active.line + 1 };
  }

  private buildMessage(rel: string, region: { start: number; end: number }, selected: string, instruction: string): string {
    return buildInlineMessage(this.atlas, rel, region, selected, instruction);
  }

  private setStatus(text: string): void { this.status.text = text; this.status.show(); }
}

const short = (m: string) => m.split('/').pop() ?? m;

let lastShadowOutput = 'No shadow run yet.';
export function showShadowOutput(): void {
  void vscode.workspace.openTextDocument({ content: lastShadowOutput, language: 'log' }).then(d => vscode.window.showTextDocument(d, { preview: true }));
}
