import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { coChange, partners } from '../src/atlas/git';

test('co-change follows renames and computes confidence', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'carto-cc-'));
  const git = (...a: string[]) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  const write = (f: string, s: string) => fs.mkdir(path.dirname(path.join(root, f)), { recursive: true }).then(() => fs.writeFile(path.join(root, f), s));
  for (let i = 0; i < 4; i++) {
    await write('cli.py', `v${i}`); await write('test_cli.py', `t${i}`);
    git('add', '.'); git('commit', '-qm', `c${i}`);
  }
  git('mv', 'cli.py', 'src_cli.py'); git('commit', '-qm', 'rename');
  await write('src_cli.py', 'v9'); await write('test_cli.py', 't9'); git('add', '.'); git('commit', '-qm', 'after');
  const cc = await coChange(root);
  const p = partners(cc, 'src_cli.py');
  assert.equal(p[0].file, 'test_cli.py');
  assert.ok(p[0].confidence > 0.8);
});
