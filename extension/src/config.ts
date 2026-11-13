import * as fs from 'node:fs/promises';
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
  relay: { firstTokenTimeoutMs: number; retriesPerLink: number; backoffMs: number; circuitOpenMs: number };
  providers: ProviderConfig[];
  /** Ordered model FQNs (`provider/model`). The first healthy link runs the turn. */
  chain: string[];
}

const DEFAULTS: CartographConfig = {
  trueforge: { baseUrl: 'http://localhost:8790' },
  relay: { firstTokenTimeoutMs: 20_000, retriesPerLink: 1, backoffMs: 800, circuitOpenMs: 300_000 },
  providers: [],
  chain: [],
};

export async function loadConfig(workspaceRoot: string, relPath: string): Promise<CartographConfig> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(workspaceRoot, relPath), 'utf8'));
    return {
      ...DEFAULTS,
      ...raw,
      trueforge: { ...DEFAULTS.trueforge, ...raw.trueforge },
      relay: { ...DEFAULTS.relay, ...raw.relay },
    };
  } catch {
    return DEFAULTS;
  }
}
