import * as path from 'node:path';
import type { Overlay } from '../changeset/overlay';
import type { Atlas } from '../atlas/atlas';
import { runInShadow, pytestSummary, shellQuote } from '../changeset/shadow';

export interface GateResult { ok: boolean; ran: boolean; summary: string; output: string; command?: string }

/**
 * Verification gate for submit_changeset: before the user is asked to review anything, run the
 * tests touched by the changeset (changed test files + tests paired with changed source files)
 * on a shadow copy with the overlay applied. A failing gate refuses the submission and hands the
 * failure back to the agent, so it fixes its own breakage instead of the reviewer finding it.
 */
export async function verifyChangeset(root: string, overlay: Overlay, atlas: Atlas, python = 'python3'): Promise<GateResult> {
  const changed = overlay.changedFiles();
  const tests = new Set<string>();
  for (const f of changed) {
    if (!f.path.endsWith('.py')) continue;
    if (/(^|\/)tests?\//.test(f.path) && /(^|\/)test_[^/]+\.py$/.test(f.path)) tests.add(f.path);
    else if (atlas.ready) for (const t of atlas.pairedTests(f.path)) tests.add(t);
  }
  if (!tests.size) return { ok: true, ran: false, summary: 'no related Python tests', output: '' };

  const command = `${python} -m pytest ${[...tests].map(t => shellQuote(`./${t}`)).join(' ')} -q -p no:cacheprovider -x`;
  const r = await runInShadow(root, changed.map(f => ({ path: f.path, content: f.after })), command, { timeoutMs: 180_000 });
  const summary = pytestSummary(r.output) ?? (r.timedOut ? 'timed out' : `exit ${r.exitCode}`);
  return { ok: r.exitCode === 0, ran: true, summary: `${[...tests].map(t => path.basename(t)).join(', ')}: ${summary}`, output: r.output, command };
}

/** The refusal sent back to the agent when the gate fails. */
export function gateRefusal(g: GateResult): string {
  return [
    `Submission refused: the tests fail on your staged changes (${g.summary}).`,
    `Command (shadow copy with your edits): ${g.command}`,
    '',
    g.output.split('\n').slice(-40).join('\n'),
    '',
    'Fix the failures with propose_edit (re-read the files first; do not delete unrelated code), then call submit_changeset again.',
  ].join('\n');
}
