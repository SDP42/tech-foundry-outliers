import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

export interface ProviderConfig {
  name: string;
  type: string;
  base_url?: string;
  auth?: { api_key: string };
  models?: { name: string; model_id: string; properties: Record<string, unknown> }[];
}

export interface CartographConfig {
  trueforge: { baseUrl: string };
  relay: { firstTokenTimeoutMs: number; retriesPerLink: number; backoffMs: number; circuitOpenMs: number; rateLimitWaitMs?: number; rateLimitRetries?: number };
  providers: ProviderConfig[];
  /** Ordered model FQNs (`provider/model`). The first healthy link runs the turn. */
  chain: string[];
  /** Extra model params per chain entry, forwarded by TrueForge to the provider as-is,
   *  e.g. { "groq/gpt-oss-120b": { "reasoning_format": "hidden" } }. */
  modelParams?: Record<string, Record<string, unknown>>;
}

const DEFAULTS: CartographConfig = {
  trueforge: { baseUrl: 'http://localhost:8790' },
  relay: { firstTokenTimeoutMs: 20_000, retriesPerLink: 1, backoffMs: 800, circuitOpenMs: 300_000 },
  providers: [],
  chain: [],
};

/**
 * Looks for the model chain config, first match wins:
 *   1. <workspace>/<relPath>          (per project)
 *   2. ~/.cartograph/config.json      (per user: keeps keys out of the projects you edit)
 *   3. extra fallbacks, e.g. the Cartograph repo itself when running from source
 * Returns the defaults (no models) when none exists; `source` says which file was used.
 */
export async function loadConfig(workspaceRoot: string, relPath: string, extra: string[] = []): Promise<CartographConfig & { source?: string }> {
  const candidates = [path.resolve(workspaceRoot, relPath), path.join(os.homedir(), '.cartograph', 'config.json'), ...extra];
  for (const file of candidates) {
    let raw: Partial<CartographConfig>;
    try { raw = JSON.parse(await fs.readFile(file, 'utf8')); } catch { continue; }
    return {
      ...DEFAULTS,
      ...raw,
      trueforge: { ...DEFAULTS.trueforge, ...raw.trueforge },
      relay: { ...DEFAULTS.relay, ...raw.relay },
      source: file,
    };
  }
  return DEFAULTS;
}
