import { TrueForge, TrueForgeApi, isEventDelta, mergeEventDelta } from '@truefoundry/trueforge-sdk';
import type { TrueForgeRest } from './rest';

type Ev = TrueForgeApi.TurnStreamingEvent;

export interface PendingCall {
  threadId: string;
  toolCallId: string;
  toolName: string;
  args: unknown;
}

export interface TurnHooks {
  /** Every event, after deltas are merged into their base message. */
  onEvent?(event: Ev, merged: Ev | undefined): void;
  /** Root-agent text as it streams. */
  onText?(chunk: string): void;
  /** The turn paused on gated tool calls. Return one decision per call. */
  onApproval(calls: PendingCall[]): Promise<{ toolCallId: string; threadId: string; allow: boolean; reason?: string }[]>;
}

export interface TurnResult {
  sessionId: string;
  output: string;
  metrics?: unknown;
}

/**
 * Runs one turn end to end: create session → stream → answer approval pauses → turn.done.
 * Throws on error or when no event arrives before `firstTokenTimeoutMs` (relay watchdog).
 * Aborting `signal` calls `sessions.cancel`, which makes TrueForge end the stream cleanly.
 */
export async function runTurn(
  client: TrueForge,
  rest: TrueForgeRest,
  agent: { name: string } | { spec: unknown },
  message: string,
  hooks: TurnHooks,
  opts: { signal: AbortSignal; firstTokenTimeoutMs: number; onSession?(id: string): void; /** continue an existing session (turns chain automatically) */ sessionId?: string },
): Promise<TurnResult> {
  const session = { id: opts.sessionId ?? await rest.createSession(agent) };
  opts.onSession?.(session.id);
  const cancel = () => void client.sessions.cancel(session.id).catch(() => undefined);
  opts.signal.addEventListener('abort', cancel, { once: true });

  const index = new Map<string, Ev>();
  let turnId: string | undefined;
  let lastEventId: string | undefined;
  let pending: { id: string; sourceEventId: string; threadId: string }[] = [];

  let stream: AsyncIterable<Ev> = await withWatchdog(
    client.sessions.createTurnStream(session.id, { input: [{ type: 'user.message', content: message }] } as never) as unknown as Promise<AsyncIterable<Ev>>,
    opts.firstTokenTimeoutMs,
  );

  try {
    for (;;) {
      let paused = false;
      for await (const ev of stream) {
        lastEventId = ev.id;
        if (isEventDelta(ev)) {
          const base = index.get(ev.id);
          if (base) mergeEventDelta(base as never, ev as never);
          const e = ev as unknown as { threadId?: string; content?: string };
          if (e.threadId === 'main' && e.content) hooks.onText?.(e.content);
          hooks.onEvent?.(ev, base);
          continue;
        }
        index.set(ev.id, ev);
        hooks.onEvent?.(ev, ev);
        const e = ev as unknown as Record<string, any>;
        if (e.type === 'turn.created') turnId = e.turnId;
        if (e.type === 'tool.approval_required') {
          for (const c of e.toolCalls ?? []) pending.push({ id: c.id, sourceEventId: c.sourceEventId, threadId: e.threadId });
        }
        if (e.type === 'turn.update' && e.state?.status === 'paused') { paused = true; break; }
        if (e.type === 'turn.done') {
          const st = e.state ?? {};
          if (st.status === 'done') return { sessionId: session.id, output: st.output?.content ?? '', metrics: st.metrics };
          if (st.status === 'cancelled') throw new DOMException(`Cancelled (${st.reason})`, 'AbortError');
          throw new Error(st.message ?? 'Turn failed');
        }
      }
      if (!paused) throw new Error('Stream ended without turn.done');

      const calls: PendingCall[] = pending.map(p => {
        const msg = index.get(p.sourceEventId) as unknown as { toolCalls?: any[] } | undefined;
        const call = msg?.toolCalls?.find(tc => tc.id === p.id);
        return {
          threadId: p.threadId,
          toolCallId: p.id,
          toolName: call?.toolInfo?.name ?? call?.function?.name ?? 'unknown',
          args: safeJson(call?.function?.arguments),
        };
      });
      pending = [];
      const decisions = await hooks.onApproval(calls);
      // Subscribe before sending so nothing the answer produces is missed.
      stream = (await client.sessions.subscribeToTurn(session.id, turnId!, { afterEventId: lastEventId } as never, { timeoutInSeconds: 900 })) as unknown as AsyncIterable<Ev>;
      await client.sessions.createTurnEvents(session.id, turnId!, {
        events: decisions.map(d => ({
          type: 'user.tool_approval',
          threadId: d.threadId,
          toolCallId: d.toolCallId,
          approval: d.allow ? { status: 'allow' } : { status: 'deny', reason: d.reason ?? 'Rejected by user' },
        })),
      } as never);
    }
  } finally {
    opts.signal.removeEventListener('abort', cancel);
  }
}

async function withWatchdog<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    t = setTimeout(() => reject(new Error(`No response from TrueForge/model within ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(t);
  }
}

function safeJson(s: unknown): unknown {
  if (typeof s !== 'string') return s;
  try { return JSON.parse(s); } catch { return s; }
}
