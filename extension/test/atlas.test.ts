import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Atlas, renderPack } from '../src/atlas/atlas';

async function miniFlask() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'carto-atlas-'));
  const files: Record<string, string> = {
    'src/pkg/cli.py': 'def routes_command():\n    """Show routes."""\n    return 1\n\ndef shell_command():\n    return 2\n',
    'src/pkg/helpers.py': 'def get_debug_flag():\n    """Debug flag."""\n    return False\n',
    'tests/test_cli.py': 'def test_routes_command():\n    assert True\n',
    'docs/cli.rst': 'Command Line\n============\n\nBuilt-in commands: routes, shell.\n',
  };
  for (const [f, s] of Object.entries(files)) { await fs.mkdir(path.dirname(path.join(root, f)), { recursive: true }); await fs.writeFile(path.join(root, f), s); }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '.'], { cwd: root });
  return root;
}

test('packs the command module first and pairs its test and docs', async () => {
  const atlas = new Atlas(await miniFlask());
  await atlas.build();
  const p = atlas.pack('add a new built-in cli command', 4000);
  const files = p.items.map(i => i.file);
  assert.equal(files[0], 'src/pkg/cli.py');
  assert.ok(files.includes('tests/test_cli.py'));
  assert.ok(files.includes('docs/cli.rst'));
  const test = p.items.find(i => i.file === 'tests/test_cli.py')!;
  assert.ok(test.reasons.some(r => r.kind === 'test-pair'));
});

test('never exceeds the budget and degrades down the ladder', async () => {
  const atlas = new Atlas(await miniFlask());
  await atlas.build();
  const p = atlas.pack('command debug flag routes shell', 300);
  assert.ok(p.used <= 300, `used ${p.used}`);
  assert.equal(p.used, p.items.reduce((n, i) => n + i.tokens, 0));
  assert.match(renderPack(p), /Context pack for/);
});

test('symbol lookups: symbolAt, symbolsIn, pairedTests, findSymbol misses', async () => {
  const atlas = new Atlas(await miniFlask());
  await atlas.build();
  assert.equal(atlas.symbolAt('src/pkg/helpers.py', 2)?.name, 'get_debug_flag');
  assert.deepEqual(atlas.symbolsIn('src/pkg/cli.py', 1, 3), ['routes_command']);
  assert.deepEqual(atlas.pairedTests('src/pkg/cli.py'), ['tests/test_cli.py']);
  assert.match(atlas.findSymbol('routes_cmd'), /No symbol named/);
});
