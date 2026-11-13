import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { TrueForge } from '@truefoundry/trueforge-sdk';
import type { CartographConfig } from '../config';

export const MCP_SERVER_NAME = 'cartograph-editor';
export const AGENT_NAMES = ['cartograph-agent', 'cartograph-inline'] as const;
export type AgentName = (typeof AGENT_NAMES)[number];

interface AgentFile {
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
 * Returns the agent manifests so the relay can re-target them to another model.
 */
export async function bootstrap(
  client: TrueForge,
  cfg: CartographConfig,
  mcp: { url: string; token: string },
  agentDir: string,
): Promise<Map<AgentName, AgentFile>> {
  for (const provider of cfg.providers) {
    await client.settings.modelProviders.createOrUpdate({ manifest: provider } as never);
  }

  await client.settings.mcpServers.createOrUpdate({
    manifest: {
      type: 'remote',
      name: MCP_SERVER_NAME,
      url: mcp.url,
      description: 'Cartograph VS Code editor tools: repo atlas retrieval, overlay edits, shadow commands, changeset review.',
      auth: { type: 'header', headers: { Authorization: `Bearer ${mcp.token}` } },
    },
  } as never);

  const existing = new Map<string, string>();
  for await (const agent of await client.agents.list()) existing.set(agent.name, agent.id);

  const agents = new Map<AgentName, AgentFile>();
  for (const name of AGENT_NAMES) {
    const file: AgentFile = JSON.parse(await fs.readFile(path.join(agentDir, `${name}.json`), 'utf8'));
    if (cfg.chain[0]) file.manifest.model.name = cfg.chain[0];
    const id = existing.get(name);
    if (id) await client.agents.update(id, { description: file.description, manifest: file.manifest } as never);
    else await client.agents.create(file as never);
    agents.set(name, file);
  }
  return agents;
}
