import type { TrueForge } from '@truefoundry/trueforge-sdk';
import type { CartographConfig } from '../config';
import type { Overlay } from '../changeset/overlay';
import { diffLines } from '../changeset/diff';
import { ModelRelay, type RelayEvent } from '../trueforge/relay';
import { runTurn, type TurnHooks, type TurnResult } from '../trueforge/turnRunner';
import { retarget, type AgentFile } from '../trueforge/bootstrap';
import type { TrueForgeRest } from '../trueforge/rest';

export interface AgentTaskOptions {
  client: TrueForge;
  rest: TrueForgeRest;
  cfg: CartographConfig;
  relay: ModelRelay;
  agentFile: AgentFile;
  overlay: Overlay;
  request: string;
  hooks: TurnHooks;
  signal: AbortSignal;
  /** true once the user has answered a submit_changeset approval */
  submitted(): boolean;
  plan(): { file: string; why: string }[];
  onSession?(id: string, model: string): void;
  onRelay?(e: RelayEvent): void;
  onNudge?(n: number, message: string): void;
  maxNudges?: number;
}

/**
 * Runs one agent-mode request to completion:
 *  - outside: the Model Relay (a failed model is replaced by the next link; the overlay is reset),
 *  - inside: "nudge to finish": if a turn ends without submit_changeset, a follow-up turn in the
 *    same TrueForge session tells the agent what is staged and what is missing. Models that stop
 *    early (empty final message after tool calls) still finish the task.
 */
export async function runAgentTask(o: AgentTaskOptions): Promise<TurnResult & { turns: number; model: string }> {
  return o.relay.run(async (model, signal) => {
    o.overlay.clear();
    const agent = model === o.cfg.chain[0] ? { name: o.agentFile.name } : retarget(o.agentFile, model, o.cfg.modelParams?.[model]);
    let sessionId: string | undefined;
    let turns = 0;
    let rateWaits = 0;
    /**
     * One turn. On a per-minute rate limit (429) mid-task, wait for the quota window and continue
     * in the SAME session with the overlay intact, instead of restarting the task from scratch.
     */
    const turn = async (message: string): Promise<TurnResult> => {
      for (;;) {
        try {
          turns++;
          return guardEmpty(await runTurn(o.client, o.rest, agent, message, o.hooks, {
            signal, firstTokenTimeoutMs: o.cfg.relay.firstTokenTimeoutMs, sessionId,
            onSession: id => { if (!sessionId) { sessionId = id; o.onSession?.(id, model); } },
          }), o.submitted());
        } catch (err) {
          // The changeset is already reviewed. Only the model's closing remark failed, so the task is done:
          // relaying or retrying here would do all of the work a second time.
          if (o.submitted() && !signal.aborted) return { output: '' } as TurnResult;
          const msg = err instanceof Error ? err.message : String(err);
          if (!sessionId || signal.aborted || !/\b429\b|rate.?limit|quota/i.test(msg) || rateWaits >= (o.cfg.relay.rateLimitRetries ?? 3)) throw err;
          rateWaits++;
          const ms = o.cfg.relay.rateLimitWaitMs ?? 35_000;
          o.onRelay?.({ kind: 'backoff', model, ms, reason: `${model}: rate limited mid-task; waiting, then continuing the same session with your staged edits` });
          await new Promise(r => setTimeout(r, ms));
          message = continuation(o.request, o.overlay, o.plan(), rateWaits);
        }
      }
    };
    let result = await turn(o.request);
    for (let n = 1; n <= (o.maxNudges ?? 3) && !o.submitted() && !signal.aborted; n++) {
      const message = continuation(o.request, o.overlay, o.plan(), n);
      o.onNudge?.(n, message);
      result = await turn(message);
    }
    return { ...result, turns, model };
  }, e => o.onRelay?.(e), o.signal);
}

/**
 * Some models (seen with Gemini 2.5 Flash) end a turn with an empty message and zero output tokens
 * right after a tool result, and keep doing so. That is a model failure, not a finished task, so it
 * is raised as an error and the relay moves to the next configured model.
 */
function guardEmpty(r: TurnResult, submitted: boolean): TurnResult {
  const out = (r.metrics as { totalOutputTokens?: number } | undefined)?.totalOutputTokens;
  if (!submitted && !r.output.trim() && out === 0) throw new Error('Model returned an empty response (0 output tokens)');
  return r;
}

function continuation(request: string, overlay: Overlay, plan: { file: string; why: string }[], n: number): string {
  const staged = overlay.changedFiles().map(f => {
    const h = diffLines((f.before ?? '').split('\n'), f.after.split('\n'));
    return `${f.path} (${f.before === null ? 'new, ' : ''}+${h.reduce((a, x) => a + x.newLines.length, 0)} −${h.reduce((a, x) => a + x.oldLines.length, 0)})`;
  });
  const stagedSet = new Set(overlay.changedFiles().map(f => f.path));
  const open = plan.filter(s => !stagedSet.has(s.file));
  return [
    `You stopped before finishing (reminder ${n}). The task is complete only after you call submit_changeset.`,
    '',
    `Original request: ${request}`,
    '',
    `Staged so far: ${staged.length ? staged.join(', ') : 'nothing yet'}.`,
    plan.length
      ? (open.length ? `Planned but not yet edited: ${open.map(s => `${s.file} (${s.why})`).join('; ')}.` : 'Every planned file has a staged edit.')
      : 'You have not declared a plan: call declare_plan first with every file the request needs (code, tests, docs).',
    '',
    'Continue now: make every remaining edit with propose_edit (re-read files before editing), run the relevant tests with run_command, fix failures, then call submit_changeset with a short summary.',
  ].join('\n');
}
