import * as vscode from 'vscode';
import type { TrueForge } from '@truefoundry/trueforge-sdk';
import type { CartographConfig } from '../config';
import type { Overlay } from '../changeset/overlay';
import * as path from 'node:path';
import { summarize } from '../changeset/apply';
import { showApplied } from '../changeset/history';
import { ModelRelay, RelayExhaustedError } from '../trueforge/relay';
import { unwrapToolCall, type RawToolCall } from '../trueforge/toolCall';
import type { PendingCall } from '../trueforge/turnRunner';
import type { AgentFile } from '../trueforge/bootstrap';
import { runAgentTask } from './task';
import { isAutoAllowed } from './policy';
import { verifyChangeset, gateRefusal } from './verify';
import type { Atlas } from '../atlas/atlas';
import type { ReviewHub, ChangesetReview } from '../inline/review';
import type { TrueForgeRest } from '../trueforge/rest';
import type { HostToPanel } from '../views/protocol';

type Decision = { allow: boolean; reason?: string };

/**
 * Drives one agent-mode request: relay over the model chain, stream events to the panel,
 * pause on approvals until the user answers, apply accepted changes atomically.
 * Cancel at any point → TrueForge cancel + overlay dropped → workspace untouched.
 */
export class AgentController {
  private abort?: AbortController;
  private readonly pending = new Map<string, (d: Decision) => void>();
  private sessionId?: string;
  private plan: { file: string; why: string }[] = [];
  private submitted = false;
  private outcome?: string;
  private changeset?: ChangesetReview;

  constructor(
    private readonly root: string,
    private readonly client: TrueForge,
    private readonly rest: TrueForgeRest,
    private readonly cfg: CartographConfig,
    private readonly relay: ModelRelay,
    private readonly overlay: Overlay,
    private readonly agentFile: () => AgentFile | undefined,
    private readonly post: (m: HostToPanel) => void,
    private readonly hub: ReviewHub,
    private readonly atlas: Atlas,
  ) {}

  /** Called by the editor tools when the agent declares its plan. */
  setPlan(steps: { file: string; why: string }[]): void { this.plan = steps; }
  /** submit_changeset's tool result: what the user did in the review. */
  reviewOutcome(): string | undefined { return this.outcome; }

  /** Open one file of the pending changeset in the diff editor (from the panel). */
  async openDiff(rel: string): Promise<void> {
    const r = this.changeset?.byPath(rel);
    if (r) await this.hub.show(r, `Cartograph changeset · ${path.basename(rel)} (proposed)`);
  }

  get busy(): boolean { return !!this.abort; }
  get sessionUrl(): string | undefined { return this.sessionId && `${this.cfg.trueforge.baseUrl}/sessions/${this.sessionId}`; }

  async send(text: string): Promise<void> {
    if (this.abort) return;
    const file = this.agentFile();
    if (!file) { this.post({ type: 'done', status: 'error', text: 'TrueForge is not connected. Start it with scripts/start-trueforge.sh.', seconds: 0 }); return; }

    this.abort = new AbortController();
    void vscode.commands.executeCommand('setContext', 'cartograph.generating', true);
    this.post({ type: 'user', text });
    const started = Date.now();
    let userAccepted = false; // once the user applies changes, relaying could duplicate work

    this.plan = []; this.submitted = false; this.outcome = undefined;
    try {
      const result = await runAgentTask({
        client: this.client, rest: this.rest, cfg: this.cfg, relay: this.relay, agentFile: file, overlay: this.overlay,
        request: await this.expandMentions(text), signal: this.abort.signal,
        submitted: () => this.submitted, plan: () => this.plan,
        onSession: (id, model) => { this.sessionId = id; this.post({ type: 'turnStart', sessionUrl: this.sessionUrl!, model }); },
        onNudge: n => this.post({ type: 'relay', kind: 'backoff', text: `The model stopped before submitting. Asking it to finish (reminder ${n}/3)…` }),
        onRelay: e => {
          if (e.kind === 'backoff') this.post({ type: 'relay', kind: 'backoff', text: `${e.reason} · retrying in ${(e.ms / 1000).toFixed(1)}s` });
          if (e.kind === 'relayed') this.post({ type: 'relay', kind: 'relayed', text: `${e.from} failed → relayed to ${e.to}` });
          if (e.kind === 'exhausted') this.post({ type: 'relay', kind: 'exhausted', text: 'Every configured model failed. Your files were not changed.' });
        },
        hooks: {
          onText: chunk => this.post({ type: 'delta', text: chunk }),
          onEvent: (ev, merged) => this.forward(ev as never, merged as never),
          onApproval: async calls => {
            const out = [];
            for (const c of calls) {
              const d = await this.decide(c);
              out.push({ toolCallId: c.toolCallId, threadId: c.threadId, allow: d.allow, reason: d.reason });
            }
            return out;
          },
        },
      });
      const m = result.metrics as { totalTokens?: number; totalCostInUsd?: number } | undefined;
      this.post({ type: 'done', status: 'done', tokens: m?.totalTokens, costUsd: m?.totalCostInUsd, seconds: (Date.now() - started) / 1000 });
    } catch (err) {
      const cancelled = this.abort?.signal.aborted || (err as Error).name === 'AbortError';
      this.overlay.clear();
      this.post({
        type: 'done',
        status: cancelled ? 'cancelled' : 'error',
        text: cancelled ? 'Stopped. Nothing was written to your files.' : friendly(err),
        seconds: (Date.now() - started) / 1000,
      });
    } finally {
      for (const resolve of this.pending.values()) resolve({ allow: false, reason: 'Run ended' });
      this.pending.clear();
      this.abort = undefined;
      void vscode.commands.executeCommand('setContext', 'cartograph.generating', false);
    }
  }

  cancel(): void {
    if (!this.abort) return;
    this.abort.abort();
    for (const resolve of this.pending.values()) resolve({ allow: false, reason: 'Cancelled by user' });
    this.pending.clear();
  }

  answer(id: string, allow: boolean, reason?: string): void {
    this.pending.get(id)?.({ allow, reason });
    this.pending.delete(id);
  }

  /** Approval policy: shadow commands on the allow-list pass; everything else asks the user. */
  private async decide(call: PendingCall): Promise<Decision> {
    const args = (call.args ?? {}) as Record<string, string>;
    if (call.toolName === 'run_command' && isAutoAllowed(args.command ?? '')) return { allow: true };

    const files = call.toolName === 'submit_changeset' ? summarize(this.overlay) : undefined;
    const summary = call.toolName === 'submit_changeset' ? (args.summary ?? 'Review the proposed changes')
      : call.toolName === 'run_command' ? `Run \`${args.command}\` in the shadow copy`
      : `${call.toolName}(${JSON.stringify(args).slice(0, 200)})`;
    this.post({ type: 'approval', approval: { id: call.toolCallId, threadId: call.threadId, tool: call.toolName, summary, files } });

    if (call.toolName !== 'submit_changeset') {
      const d = await new Promise<Decision>(resolve => this.pending.set(call.toolCallId, resolve));
      this.post({ type: 'approvalResolved', id: call.toolCallId, allow: d.allow });
      return d;
    }

    // Verification gate: related tests must pass on a shadow copy before the user is asked to review.
    const python = vscode.workspace.getConfiguration('cartograph').get<string>('pythonCommand', 'python3');
    this.post({ type: 'relay', kind: 'backoff', text: 'Running the related tests on a shadow copy before review…' });
    const gate = await verifyChangeset(this.root, this.overlay, this.atlas, python);
    if (!gate.ok) {
      this.post({ type: 'relay', kind: 'exhausted', text: `Tests failed on the proposed change (${gate.summary}). Sent back to the agent to fix.` });
      return { allow: false, reason: gateRefusal(gate) };
    }
    if (gate.ran) this.post({ type: 'relay', kind: 'relayed', text: `✓ Verified on a shadow copy: ${gate.summary}` });

    // submit_changeset: every changed file opens in the diff editor with per-hunk Accept/Reject;
    // Apply (panel button or CodeLens) writes all non-rejected hunks as one undoable edit.
    this.submitted = true;
    const changeset = this.hub.openChangeset(this.root, this.overlay.changedFiles());
    this.changeset = changeset;
    void changeset.showAll();
    const fromPanel = new Promise<Decision>(resolve => this.pending.set(call.toolCallId, resolve));
    void fromPanel.then(d => (d.allow ? changeset.apply() : changeset.discard()));
    const result = await changeset.done;
    this.pending.delete(call.toolCallId);
    this.changeset = undefined;
    this.overlay.clear();
    if (result === 'discarded') {
      this.outcome = 'The user discarded the whole changeset; nothing was written. Stop here.';
      this.post({ type: 'approvalResolved', id: call.toolCallId, allow: false });
      return { allow: false, reason: this.outcome };
    }
    const perFile = result.files.map(f => `${path.relative(this.root, f.path)}: ${f.applied}/${f.total}`).join(', ');
    this.outcome = `The user reviewed the changeset hunk by hunk and applied ${result.applied} of ${result.total} hunks (${perFile}). It is saved. Do not make further edits; summarise in one or two sentences.`;
    showApplied(`Cartograph: applied ${result.applied} of ${result.total} hunk(s) in ${result.files.filter(f => f.applied).length} file(s).`);
    this.post({ type: 'approvalResolved', id: call.toolCallId, allow: true });
    return { allow: true };
  }

  private forward(ev: Record<string, any>, merged: Record<string, any> | undefined): void {
    switch (ev.type) {
      case 'model.message':
        for (const c of merged?.toolCalls ?? []) {
          this.post({ type: 'toolCall', call: panelCall(c, ev.threadId) });
        }
        break;
      case 'model.message.delta':
        // tool calls stream in as deltas; announce them once their arguments are complete
        if (ev.finishReason === 'tool_calls' || ev.finishReason === 'tool-calls') {
          for (const c of merged?.toolCalls ?? []) {
            this.post({ type: 'toolCall', call: panelCall(c, ev.threadId) });
          }
        }
        break;
      case 'tool.response':
        this.post({ type: 'toolResult', id: ev.toolCallId, result: String(ev.content ?? ''), isError: !!ev.isError });
        break;
      case 'thread.created':
        this.post({ type: 'thread', threadId: ev.threadId, title: ev.title ?? 'scout', status: 'running' });
        break;
      case 'thread.done':
        this.post({ type: 'thread', threadId: ev.threadId, title: '', status: ev.state?.status === 'error' ? 'error' : 'done' });
        break;
    }
  }

  /** `@path/to/file` mentions become an explicit hint block the agent sees first. */
  private async expandMentions(text: string): Promise<string> {
    const mentions = [...text.matchAll(/(?:^|\s)@([\w./-]+)/g)].map(m => m[1]);
    if (!mentions.length) return text;
    return `${text}\n\n[The user explicitly mentioned: ${mentions.join(', ')}. Read these first.]`;
  }
}

/** Tool call as the panel shows it: the real tool and its arguments, not the deferred-tools wrapper. */
function panelCall(c: RawToolCall & { id: string }, threadId: string) {
  const { name, args } = unwrapToolCall(c);
  return { id: c.id, name, args: typeof args === 'string' ? args : JSON.stringify(args ?? {}), threadId };
}

function friendly(err: unknown): string {
  if (err instanceof RelayExhaustedError) return `Every configured model failed:\n${err.reasons.join('\n')}\nYour files were not changed.`;
  const msg = err instanceof Error ? err.message : String(err);
  if (/ECONNREFUSED|fetch failed/i.test(msg)) return 'Cannot reach TrueForge. Start it with scripts/start-trueforge.sh.';
  return `${msg.split('\n')[0]}\nYour files were not changed.`;
}
