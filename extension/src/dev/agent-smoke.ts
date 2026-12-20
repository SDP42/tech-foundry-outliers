/**
 * Headless agent mode (Task B): real Atlas, overlay, shadow runs, agent definition and approvals.
 *   node extension/dist/agent-smoke.js <repo> "<request>" [--apply]
 * Auto-approves allow-listed shadow commands and accepts the submitted changeset (accept-all).
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { loadConfig } from '../config';
import { Overlay } from '../changeset/overlay';
import { diffLines } from '../changeset/diff';
import { startMcpServer } from '../mcp/server';
import { createEditorTools } from '../mcp/tools';
import { bootstrap, createClient } from '../trueforge/bootstrap';
import { TrueForgeRest } from '../trueforge/rest';
import { ModelRelay } from '../trueforge/relay';
import { runAgentTask } from '../agent/task';
import { Atlas } from '../atlas/atlas';
import { verifyChangeset, gateRefusal } from '../agent/verify';

const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const short = (s: unknown, n = 110) => String(s ?? '').replace(/\s+/g, ' ').slice(0, n);

async function main() {
  const [root, request, flag] = process.argv.slice(2);
  const repo = path.resolve(__dirname, '../..');
  const cfg = await loadConfig(repo, process.env.CARTOGRAPH_CONFIG ?? 'cartograph.config.json');
  const t0 = Date.now();
  const at = () => dim(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s]`);

  const atlas = new Atlas(root);
  const overlay = new Overlay(root);
  const astats = await atlas.build();
  console.log(at(), `atlas: ${astats.files} files, ${astats.chunks} chunks, ${astats.commits} commits (${astats.ms} ms)`);

  let outcome: string | undefined;
  let submitted = false;
  let plan: { file: string; why: string }[] = [];
  let snapshot: ReturnType<Overlay['changedFiles']> = [];
  const tools = createEditorTools(root, overlay, atlas, {
    onPlan: steps => { plan = steps; console.log(at(), 'PLAN'); for (const s of steps) console.log('        ☐', s.file, dim('— ' + s.why)); },
    onEdit: f => console.log(at(), 'staged', f),
    onLedger: p => {
      console.log(at(), `LEDGER ${p.used}/${p.budget} tok · top: ` + p.items.slice(0, 4).map(i => `${i.file} [${i.reasons.map(r => r.kind).join(',')}]`).join(' | '));
    },
    mentions: () => [],
    budget: () => 4000,
    onShadowRun: (cmd, code) => console.log(at(), `shadow run "${cmd}" → exit ${code}`),
    reviewOutcome: () => outcome,
  });
  const mcp = await startMcpServer(tools);
  const client = createClient(cfg.trueforge.baseUrl);
  const rest = new TrueForgeRest(cfg.trueforge.baseUrl);
  const agents = await bootstrap(rest, cfg, mcp, path.join(repo, 'agent'));
  const file = agents.get('cartograph-agent')!;
  const relay = new ModelRelay(cfg.relay, () => cfg.chain);
  const calls = new Map<string, { name: string; args: string; thread: string }>();
  let sessionUrl = '';

  const result = await runAgentTask({
    client, rest, cfg, relay, agentFile: file, overlay, request, signal: new AbortController().signal,
    submitted: () => submitted, plan: () => plan,
    onSession: (id, model) => { sessionUrl = `${cfg.trueforge.baseUrl}/sessions/${id}`; console.log(at(), 'model', model, '· session', sessionUrl); },
    onRelay: e => console.log(at(), 'relay', e.kind, (e as any).reason ?? (e as any).to ?? ''),
    onNudge: n => console.log(at(), `NUDGE ${n}: turn ended without submit_changeset → continuing in the same session`),
    hooks: {
      onEvent: (ev, merged) => {
        const e = ev as any, m = merged as any;
        for (const c of m?.toolCalls ?? []) calls.set(c.id, { name: c.toolInfo?.name ?? c.function?.name, args: c.function?.arguments ?? '', thread: e.threadId });
        if (e.type === 'thread.created') console.log(at(), `SCOUT ⟡ ${short(e.title, 80)}`);
        if (e.type === 'thread.done') console.log(at(), `scout done (${e.state?.status})`);
        if (e.type === 'tool.response') {
          const c = calls.get(e.toolCallId);
          const lane = c && c.thread !== 'main' ? '  ↳ ' : '';
          console.log(at(), `${lane}${c?.name ?? 'tool'}(${short(c?.args, 70)}) → ${short(e.content, 90)}`);
        }
        if (e.type === 'turn.done') console.log(at(), 'turn.done', e.state?.status);
      },
      onApproval: async pending => {
        const out = [];
        for (const c of pending) {
          if (c.toolName === 'submit_changeset') {
            const gate = await verifyChangeset(root, overlay, atlas);
            console.log(at(), `GATE ${gate.ran ? (gate.ok ? 'pass' : 'FAIL') : 'skipped'} · ${gate.summary}`);
            if (!gate.ok) console.log(gate.output.split('\n').filter(l => /Error|error|assert|FAILED|def test|^E /.test(l)).slice(-10).map(l => '        │ ' + l.slice(0, 160)).join('\n'));
            if (!gate.ok) { out.push({ toolCallId: c.toolCallId, threadId: c.threadId, allow: false, reason: gateRefusal(gate) }); continue; }
            submitted = true;
            snapshot = overlay.changedFiles();
            const hunks = snapshot.reduce((n, f) => n + diffLines((f.before ?? '').split('\n'), f.after.split('\n')).length, 0);
            outcome = `User reviewed the changeset: applied ${hunks} of ${hunks} hunks across ${snapshot.length} file(s). Done; do not make further edits.`;
            console.log(at(), `APPROVAL submit_changeset: ${snapshot.length} files, ${hunks} hunks → accept all`);
          } else console.log(at(), `APPROVAL ${c.toolName}(${short(JSON.stringify(c.args), 80)}) → allow`);
          out.push({ toolCallId: c.toolCallId, threadId: c.threadId, allow: true });
        }
        return out;
      },
    },
  });
  console.log(at(), `finished on ${result.model} after ${result.turns} turn(s)`);

  if (!snapshot.length) snapshot = overlay.changedFiles();
  console.log('\n' + at(), `DONE · ${JSON.stringify(result.metrics)}`);
  console.log('Final reply:', short(result.output, 400));
  console.log(`\nChangeset: ${snapshot.length} file(s)`);
  for (const f of snapshot) {
    const h = diffLines((f.before ?? '').split('\n'), f.after.split('\n'));
    console.log(`  ${f.before === null ? 'new ' : ''}${f.path}: ${h.length} hunk(s), +${h.reduce((n, x) => n + x.newLines.length, 0)} −${h.reduce((n, x) => n + x.oldLines.length, 0)}`);
  }
  if (flag === '--apply') {
    for (const f of snapshot) { await fs.mkdir(path.dirname(path.join(root, f.path)), { recursive: true }); await fs.writeFile(path.join(root, f.path), f.after); }
    console.log('applied to disk');
  }
  await mcp.close();
}
main().catch(e => { console.error('[agent] FAILED:', e?.message ?? e); process.exit(1); });
