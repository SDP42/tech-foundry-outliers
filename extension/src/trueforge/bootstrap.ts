import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { TrueForge } from '@truefoundry/trueforge-sdk';
import type { CartographConfig } from '../config';
import { TrueForgeRest } from './rest';

export const MCP_SERVER_NAME = 'cartograph-editor';
export const AGENT_NAMES = ['cartograph-agent', 'cartograph-inline'] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

export interface AgentFile {
  name: AgentName;
  description: string;
  manifest: { model: { name: string; params?: Record<string, unknown> } } & Record<string, unknown>;
}

export function createClient(baseUrl: string): TrueForge {
  // SSE turns can run for minutes; the SDK default (60 s) would cut them off.
  return new TrueForge({ baseUrl, timeoutInSeconds: 900 });
}

/**
 * Makes TrueForge ready for this editor window, idempotently:
 *  1. push model providers from cartograph.config.json (keys go to TrueForge, never to us),
 *  2. register this window's MCP server (random port + per-launch token),
 *  3. upsert the agent definitions shipped in /agent.
 * Returns the agent files so the relay can re-target them to another model (inline spec).
 */
export async function bootstrap(
  rest: TrueForgeRest,
  cfg: CartographConfig,
  mcp: { url: string; token: string },
  agentDir: string,
): Promise<Map<AgentName, AgentFile>> {
  for (const provider of cfg.providers) await rest.upsertModelProvider(provider);

  await rest.upsertMcpServer({
    type: 'remote',
    name: MCP_SERVER_NAME,
    url: mcp.url,
    description: 'Cartograph VS Code editor tools: repo atlas retrieval, overlay edits, shadow commands, changeset review.',
    auth: { type: 'header', headers: { Authorization: `Bearer ${mcp.token}` } },
  });

  const existing = new Map((await rest.listAgents()).map(a => [a.name, a.id]));
  const agents = new Map<AgentName, AgentFile>();
  for (const name of AGENT_NAMES) {
    const file: AgentFile = JSON.parse(await fs.readFile(path.join(agentDir, `${name}.json`), 'utf8'));
    if (cfg.chain[0]) {
      file.manifest.model.name = cfg.chain[0];
      file.manifest.model.params = { ...file.manifest.model.params, ...cfg.modelParams?.[cfg.chain[0]] };
    }
    const id = existing.get(name);
    if (id) await rest.updateAgent(id, file.description, file.manifest);
    else await rest.createAgent(name, file.description, file.manifest);
    agents.set(name, file);
  }
  return agents;
}

/** Same agent, different model (plus that model's extra params): an inline spec session for relay links. */
export function retarget(file: AgentFile, model: string, params?: Record<string, unknown>): { spec: unknown } {
  return { spec: { ...file.manifest, model: { ...file.manifest.model, name: model, params: { ...file.manifest.model.params, ...params } } } };
}
