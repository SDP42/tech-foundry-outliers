import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Overlay } from '../src/changeset/overlay';
import { Atlas } from '../src/atlas/atlas';
import { verifyChangeset, gateRefusal } from '../src/agent/verify';

test('changes without Python tests pass the gate without running anything', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'carto-gate-'));
  await fs.writeFile(path.join(root, 'README.md'), '# x\n');
  execFileSync('git', ['init', '-q'], { cwd: root }); execFileSync('git', ['add', '.'], { cwd: root });
  const o = new Overlay(root);
  await o.write('README.md', '# y\n');
  const g = await verifyChangeset(root, o, new Atlas(root));
  assert.equal(g.ok, true);
  assert.equal(g.ran, false);
});

test('the refusal message carries the summary, the command and a fix instruction', () => {
  const msg = gateRefusal({ ok: false, ran: true, summary: 'test_cli.py: 1 failed', output: 'E   AssertionError', command: 'python3 -m pytest tests/test_cli.py' });
  assert.match(msg, /Submission refused/);
  assert.match(msg, /pytest tests\/test_cli.py/);
  assert.match(msg, /AssertionError/);
  assert.match(msg, /call submit_changeset again/);
});
