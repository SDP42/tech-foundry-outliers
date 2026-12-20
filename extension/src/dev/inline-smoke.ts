/**
 * Headless Task A: same prompt, agent, MCP tools and approval path as the editor, minus the UI.
 *   node extension/dist/inline-smoke.js <repo> <file> <symbol> "<instruction>" [--apply]
 * Prints the streamed hunks; with --apply writes the accepted edit (accept-all) to the file.
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { loadConfig } from '../config';
import { Overlay } from '../changeset/overlay';
import { diffLines } from '../changeset/diff';
import { startMcpServer, type EditorTools } from '../mcp/server';
import { bootstrap, createClient, retarget } from '../trueforge/bootstrap';
import { TrueForgeRest } from '../trueforge/rest';
import { ModelRelay } from '../trueforge/relay';
import { runTurn } from '../trueforge/turnRunner';
import { Atlas } from '../atlas/atlas';
import { buildInlineMessage } from '../inline/prompt';
import { markReviewed, takeReviewed } from '../inline/reviewed';
import { partialStringField, proposalFromText } from '../inline/partialJson';

async function main() {
  const [root, rel, symbol, instruction, flag] = process.argv.slice(2);
  const repo = path.resolve(__dirname, '../..');
  const cfg = await loadConfig(repo, process.env.CARTOGRAPH_CONFIG ?? 'cartograph.config.json');
  const log = (...a: unknown[]) => console.log('\x1b[2m[inline]\x1b[0m', ...a);

  const atlas = new Atlas(root);
  await atlas.build();
  const sym = atlas.findSymbol(symbol);
  const def = /:(\d+)-(\d+)/.exec(sym);
  if (!def) throw new Error(`symbol ${symbol} not found`);
  const region = { start: Number(def[1]) - 1, end: Number(def[2]) };
  const original = await fs.readFile(path.join(root, rel), 'utf8');
  const lines = original.split('\n');
  const selected = lines.slice(region.start, region.end).join('\n');
  log(`selection ${rel}:${region.start + 1}-${region.end} (${symbol})`);

  const overlay = new Overlay(root);
  const tools: EditorTools = {
    contextPack: async ({ query }) => 'n/a', readFile: async ({ path: p }) => overlay.read(p), searchCode: async () => 'n/a',
    declarePlan: async () => 'ok',
    proposeEdit: async ({ path: p, old_text, new_text }) => takeReviewed(p, old_text) ?? (await overlay.replace(p, old_text, new_text), 'staged'),
    createFile: async () => 'n/a', findSymbol: async () => 'n/a', coChangedFiles: async () => 'n/a', listDir: async () => 'n/a',
    runCommand: async () => 'n/a', submitChangeset: async () => 'n/a',
  };
  const mcp = await startMcpServer(tools);
  const client = createClient(cfg.trueforge.baseUrl);
  const rest = new TrueForgeRest(cfg.trueforge.baseUrl);
  const agents = await bootstrap(rest, cfg, mcp, path.join(repo, 'agent'));
  const file = agents.get('cartograph-inline')!;
  const relay = new ModelRelay(cfg.relay, () => cfg.chain);

  const message = buildInlineMessage(atlas, rel, region, selected, instruction);
  const started = Date.now();
  let streamedChars = 0, firstAt = 0, proposal: string | undefined, reply = '';
  await relay.run(async (model, signal) => {
    log('model', model);
    const agent = model === cfg.chain[0] ? { name: file.name } : retarget(file, model, cfg.modelParams?.[model]);
    return await runTurn(client, rest, agent, message, {
      onText: c => { reply += c; },
      onEvent: (_e, merged) => {
        const call = (merged as any)?.toolCalls?.find((c: any) => /"new_text"/.test(c.function?.arguments ?? ''));
        const partial = call?.function?.arguments && partialStringField(call.function.arguments, 'new_text');
        if (partial !== undefined && partial.length > streamedChars) { if (!firstAt) firstAt = Date.now(); streamedChars = partial.length; process.stdout.write('.'); }
      },
      onApproval: async calls => calls.map(c => {
        const a = c.args as any;
        proposal = a?.new_text;
        markReviewed(a?.path ?? rel, a?.old_text ?? '', 'User reviewed the edit in the editor: applied all hunks. Do not retry.');
        return { toolCallId: c.toolCallId, threadId: c.threadId, allow: true };
      }),
    }, { signal, firstTokenTimeoutMs: cfg.relay.firstTokenTimeoutMs }).catch(err => {
      // Same rule as the editor: once the edit is reviewed, a failed closing remark does not matter.
      if (proposal === undefined) throw err;
      log('edit already reviewed; ignoring a failed closing reply');
      return undefined;
    });
  }, e => log('relay', e.kind, (e as any).reason ?? (e as any).to ?? ''), new AbortController().signal);

  console.log();
  if (!proposal) { proposal = proposalFromText(reply); if (proposal) log('recovered proposal from a text-form tool call / code block'); }
  if (!proposal) { log('NO PROPOSAL. reply:', reply.slice(0, 300)); process.exit(2); }
  const after = [...lines.slice(0, region.start), ...proposal.split('\n'), ...lines.slice(region.end)];
  const hunks = diffLines(lines, after);
  log(`proposal in ${((Date.now() - started) / 1000).toFixed(1)}s (first streamed token at ${firstAt ? ((firstAt - started) / 1000).toFixed(1) + 's' : 'n/a'}), ${hunks.length} hunk(s):`);
  for (const h of hunks) {
    console.log(`@@ line ${h.oldStart + 1}`);
    for (const l of h.oldLines) console.log(`\x1b[31m- ${l}\x1b[0m`);
    for (const l of h.newLines) console.log(`\x1b[32m+ ${l}\x1b[0m`);
  }
  if (flag === '--apply') { await fs.writeFile(path.join(root, rel), after.join('\n')); log('applied to', rel); }
  await mcp.close();
}
main().catch(e => { console.error('[inline] FAILED:', e?.message ?? e); process.exit(1); });
