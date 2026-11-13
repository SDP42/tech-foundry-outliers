import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { runInShadow, pytestSummary } from '../src/changeset/shadow';

test('runs against the edited copy and leaves the real file alone', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'carto-test-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  await fs.writeFile(path.join(root, 'a.txt'), 'original');
  execFileSync('git', ['add', '.'], { cwd: root });
  const r = await runInShadow(root, [{ path: 'a.txt', content: 'proposed' }], 'cat a.txt');
  assert.equal(r.exitCode, 0);
  assert.equal(r.output, 'proposed');
  assert.equal(await fs.readFile(path.join(root, 'a.txt'), 'utf8'), 'original');
});

test('summarises pytest output', () => {
  assert.equal(pytestSummary('...\n===== 2 failed, 3 passed in 0.12s ====='), '2 failed, 3 passed');
  assert.equal(pytestSummary('.....  [100%]\n5 passed, 30 deselected in 0.03s'), '5 passed, 30 deselected');
});
