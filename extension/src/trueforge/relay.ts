import type { CartographConfig } from '../config';

export type RelayEvent =
  | { kind: 'attempt'; model: string; attempt: number }
  | { kind: 'backoff'; model: string; ms: number; reason: string }
  | { kind: 'relayed'; from: string; to: string; reason: string }
  | { kind: 'exhausted'; reasons: string[] };

export class RelayExhaustedError extends Error {
  constructor(readonly reasons: string[]) {
    super(`All configured models failed:\n${reasons.join('\n')}`);
  }
}

/**
 * Model Relay: runs an attempt on each link of the model chain in order, with a retry +
 * backoff per link and a circuit breaker so known-dead models are skipped for a while.
 * The caller guarantees an attempt has no side effects on disk (writes stay in the overlay),
 * so moving to the next link is always safe.
 */
export class ModelRelay {
  private readonly openUntil = new Map<string, number>();

  constructor(private readonly cfg: CartographConfig['relay'], private readonly chain: () => string[]) {}

  async run<T>(attempt: (model: string, signal: AbortSignal) => Promise<T>, onEvent: (e: RelayEvent) => void, outer: AbortSignal): Promise<T> {
    const reasons: string[] = [];
    const links = this.chain().filter(m => (this.openUntil.get(m) ?? 0) < Date.now());
    const candidates = links.length ? links : this.chain(); // all open → try anyway
    let previous: string | undefined;

    for (const model of candidates) {
      if (previous) onEvent({ kind: 'relayed', from: previous, to: model, reason: reasons.at(-1) ?? '' });
      for (let i = 0; i <= this.cfg.retriesPerLink; i++) {
        if (outer.aborted) throw new DOMException('Cancelled', 'AbortError');
        onEvent({ kind: 'attempt', model, attempt: i + 1 });
        try {
          return await attempt(model, outer);
        } catch (err) {
          if (outer.aborted || (err as { noRelay?: boolean }).noRelay) throw err;
          const reason = `${model}: ${describe(err)}`;
          reasons.push(reason);
          if (i < this.cfg.retriesPerLink) {
            const ms = this.cfg.backoffMs * 2 ** i * (0.8 + Math.random() * 0.4);
            onEvent({ kind: 'backoff', model, ms, reason });
            await sleep(ms, outer);
          }
        }
      }
      this.openUntil.set(model, Date.now() + this.cfg.circuitOpenMs);
      previous = model;
    }
    onEvent({ kind: 'exhausted', reasons });
    throw new RelayExhaustedError(reasons);
  }
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message.split('\n')[0].slice(0, 200);
  return String(err).slice(0, 200);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Cancelled', 'AbortError')); }, { once: true });
  });
}
