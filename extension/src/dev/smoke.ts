/**
 * Headless end-to-end smoke test (no VS Code needed):
 *   config → MCP server → TrueForge bootstrap → session → streamed turn → MCP tool calls → approval.
 * Usage: node extension/dist/smoke.js <workspaceRoot> "<message>" [agent]
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { loadConfig } from '../config';
import { Overlay } from '../changeset/overlay';
import { startMcpServer, type EditorTools } from '../mcp/server';
import { bootstrap, createClient } from '../trueforge/bootstrap';
import { runTurn } from '../trueforge/turnRunner';
import { TrueForgeRest } from '../trueforge/rest';

async function main() {
  const [root = process.cwd(), message = 'Read README.md and tell me in one sentence what this project is.', agent = 'cartograph-agent'] = process.argv.slice(2);
  const repo = path.resolve(__dirname, '../..');
  const cfg = await loadConfig(repo, 'cartograph.config.json');
  const overlay = new Overlay(path.resolve(root));
  const log = (...a: unknown[]) => console.log('\x1b[2m[smoke]\x1b[0m', ...a);

  const tools: EditorTools = {
    contextPack: async ({ query }) => `context_pack(${query}): Atlas not built in smoke mode.`,
    readFile: async ({ path: p }) => (await overlay.read(p)).slice(0, 6000),
    searchCode: async ({ query }) => `search_code(${query}): not available in smoke mode.`,
    declarePlan: async ({ steps }) => { log('plan', steps); return 'ok'; },
    proposeEdit: async ({ path: p, old_text, new_text }) => { await overlay.replace(p, old_text, new_text); return `Staged edit to ${p}.`; },
    createFile: async ({ path: p, content }) => { await overlay.write(p, content); return `Staged ${p}.`; },
    findSymbol: async () => 'n/a',
    coChangedFiles: async () => 'n/a',
    listDir: async ({ path: p }) => (await fs.readdir(overlay.resolve(p))).join('\n'),
    runCommand: async () => 'n/a',
    submitChangeset: async () => 'n/a',
  };

  const mcp = await startMcpServer(tools);
  log('MCP server', mcp.url);
  const client = createClient(cfg.trueforge.baseUrl);
  const rest = new TrueForgeRest(cfg.trueforge.baseUrl);
  await bootstrap(rest, cfg, mcp, path.join(repo, 'agent'));
  log('bootstrapped: providers', cfg.providers.map(p => p.name), 'chain', cfg.chain);

  const ac = new AbortController();
  process.on('SIGINT', () => ac.abort());
  const started = Date.now();
  const result = await runTurn(client, rest, { name: agent }, message, {
    onText: chunk => process.stdout.write(chunk),
    onEvent: ev => {
      const e = ev as unknown as Record<string, any>;
      if (e.type === 'model.message' && e.toolCalls?.length) for (const c of e.toolCalls) log('tool call →', c.function?.name, c.function?.arguments?.slice?.(0, 120));
      if (e.type === 'tool.response') log('tool result ←', String(e.content).slice(0, 120).replace(/\n/g, ' '));
      if (['turn.created', 'turn.update', 'turn.done', 'thread.created', 'mcp.initialize'].includes(e.type)) log(e.type, e.state?.status ?? '');
    },
    onApproval: async calls => {
      log('approval requested', calls.map(c => c.toolName));
      return calls.map(c => ({ toolCallId: c.toolCallId, threadId: c.threadId, allow: true }));
    },
  }, { signal: ac.signal, firstTokenTimeoutMs: cfg.relay.firstTokenTimeoutMs, onSession: id => log('session', `${cfg.trueforge.baseUrl}/sessions/${id}`) });

  console.log();
  log('done in', ((Date.now() - started) / 1000).toFixed(1), 's · metrics', JSON.stringify(result.metrics));
  log('overlay changes', overlay.changedFiles().map(f => f.path));
  await mcp.close();
}

main().catch(err => { console.error('\n[smoke] FAILED:', err?.message ?? err); process.exit(1); });
