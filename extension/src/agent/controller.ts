import * as vscode from 'vscode';
import type { TrueForge } from '@truefoundry/trueforge-sdk';
import type { CartographConfig } from '../config';
import type { Overlay } from '../changeset/overlay';
import { applyOverlay, summarize } from '../changeset/apply';
import { ModelRelay, RelayExhaustedError } from '../trueforge/relay';
import { runTurn, type PendingCall } from '../trueforge/turnRunner';
import { retarget, type AgentFile } from '../trueforge/bootstrap';
import type { TrueForgeRest } from '../trueforge/rest';
import type { HostToPanel } from '../views/protocol';

/** Commands safe to run without asking (they execute in the shadow copy, never on real files). */
const AUTO_ALLOW = /^\s*(python3?|pytest|flask|ls|cat|git (status|diff|log))\b/;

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
  private undoLast?: () => Promise<boolean>;

  constructor(
    private readonly root: string,
    private readonly client: TrueForge,
    private readonly rest: TrueForgeRest,
    private readonly cfg: CartographConfig,
    private readonly relay: ModelRelay,
    private readonly overlay: Overlay,
    private readonly agentFile: () => AgentFile | undefined,
    private readonly post: (m: HostToPanel) => void,
  ) {}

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

    try {
      const result = await this.relay.run(async (model, signal) => {
        this.overlay.clear(); // a fresh attempt never inherits a failed attempt's edits
        const agent = model === this.cfg.chain[0] ? { name: file.name } : retarget(file, model);
        try {
          return await runTurn(this.client, this.rest, agent, await this.expandMentions(text), {
            onText: chunk => this.post({ type: 'delta', text: chunk }),
            onEvent: (ev, merged) => this.forward(ev as never, merged as never),
            onApproval: async calls => {
              const out = [];
              for (const c of calls) {
                const d = await this.decide(c);
                if (d.allow && c.toolName === 'submit_changeset') userAccepted = true;
                out.push({ toolCallId: c.toolCallId, threadId: c.threadId, allow: d.allow, reason: d.reason });
              }
              return out;
            },
          }, {
            signal,
            firstTokenTimeoutMs: this.cfg.relay.firstTokenTimeoutMs,
            onSession: id => { this.sessionId = id; this.post({ type: 'turnStart', sessionUrl: this.sessionUrl!, model }); },
          });
        } catch (err) {
          if (userAccepted) throw Object.assign(err as Error, { noRelay: true });
          throw err;
        }
      }, e => {
        if (e.kind === 'backoff') this.post({ type: 'relay', kind: 'backoff', text: `${e.reason} · retrying in ${(e.ms / 1000).toFixed(1)}s` });
        if (e.kind === 'relayed') this.post({ type: 'relay', kind: 'relayed', text: `${e.from} failed → relayed to ${e.to}` });
        if (e.kind === 'exhausted') this.post({ type: 'relay', kind: 'exhausted', text: 'Every configured model failed. Your files were not changed.' });
      }, this.abort.signal);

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

  async undo(): Promise<void> {
    if (!this.undoLast) { void vscode.window.showInformationMessage('Cartograph: nothing to undo.'); return; }
    const ok = await this.undoLast();
    this.undoLast = undefined;
    void vscode.window.showInformationMessage(ok ? 'Cartograph: changeset undone.' : 'Cartograph: undo failed; files are unchanged.');
  }

  /** Approval policy: shadow commands on the allow-list pass; everything else asks the user. */
  private async decide(call: PendingCall): Promise<Decision> {
    const args = (call.args ?? {}) as Record<string, string>;
    if (call.toolName === 'run_command' && AUTO_ALLOW.test(args.command ?? '')) return { allow: true };

    const files = call.toolName === 'submit_changeset' ? summarize(this.overlay) : undefined;
    const summary = call.toolName === 'submit_changeset' ? (args.summary ?? 'Review the proposed changes')
      : call.toolName === 'run_command' ? `Run \`${args.command}\` in the shadow copy`
      : `${call.toolName}(${JSON.stringify(args).slice(0, 200)})`;
    this.post({ type: 'approval', approval: { id: call.toolCallId, threadId: call.threadId, tool: call.toolName, summary, files } });

    const d = await new Promise<Decision>(resolve => this.pending.set(call.toolCallId, resolve));
    if (d.allow && call.toolName === 'submit_changeset') {
      try {
        this.undoLast = await applyOverlay(this.root, this.overlay);
      } catch (err) {
        this.post({ type: 'approvalResolved', id: call.toolCallId, allow: false });
        return { allow: false, reason: `Apply failed: ${(err as Error).message}` };
      }
    }
    if (!d.allow && call.toolName === 'submit_changeset') this.overlay.clear();
    this.post({ type: 'approvalResolved', id: call.toolCallId, allow: d.allow });
    return d;
  }

  private forward(ev: Record<string, any>, merged: Record<string, any> | undefined): void {
    switch (ev.type) {
      case 'model.message':
        for (const c of merged?.toolCalls ?? []) {
          this.post({ type: 'toolCall', call: { id: c.id, name: c.toolInfo?.name ?? c.function?.name, args: c.function?.arguments ?? '', threadId: ev.threadId } });
        }
        break;
      case 'model.message.delta':
        // tool calls stream in as deltas; announce them once their arguments are complete
        if (ev.finishReason === 'tool_calls' || ev.finishReason === 'tool-calls') {
          for (const c of merged?.toolCalls ?? []) {
            this.post({ type: 'toolCall', call: { id: c.id, name: c.toolInfo?.name ?? c.function?.name, args: c.function?.arguments ?? '', threadId: ev.threadId } });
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

function friendly(err: unknown): string {
  if (err instanceof RelayExhaustedError) return `Every configured model failed:\n${err.reasons.join('\n')}\nYour files were not changed.`;
  const msg = err instanceof Error ? err.message : String(err);
  if (/ECONNREFUSED|fetch failed/i.test(msg)) return 'Cannot reach TrueForge. Start it with scripts/start-trueforge.sh.';
  return `${msg.split('\n')[0]}\nYour files were not changed.`;
}
