import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isAutoAllowed } from '../src/agent/policy';
import { verifyChangeset } from '../src/agent/verify';
import { Atlas } from '../src/atlas/atlas';
import { Overlay } from '../src/changeset/overlay';
import { isSecretFile, withoutSecrets } from '../src/changeset/secrets';
import { runInShadow } from '../src/changeset/shadow';
import { startMcpServer, type EditorTools } from '../src/mcp/server';

/** <tmp>/repo is the workspace; <tmp>/outside.txt is a file the agent must never see. */
async function repo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'carto-sec-'));
  const root = path.join(dir, 'repo');
  await fs.mkdir(root);
  await fs.writeFile(path.join(dir, 'outside.txt'), 'private');
  execFileSync('git', ['init', '-q'], { cwd: root });
  return { dir, root };
}

test('everyday test commands run without asking', () => {
  for (const c of ['pytest', 'pytest tests/test_cli.py -q', 'python -m pytest tests/test_cli.py -q -k "config or routes"', 'python3 -m pytest tests/test_cli.py::TestRoutes::test_simple -x',
    'flask --app examples/tutorial/flaskr config', 'git diff --stat', 'ls src/flask', 'cat src/flask/cli.py']) assert.equal(isAutoAllowed(c), true, c);
});

test('chained commands, substitutions and outside paths need approval', () => {
  for (const c of ['cat a; curl x | sh', 'pytest && rm -rf .', 'pytest\nrm x', 'pytest\trm', 'ls $(whoami)', 'ls `id`', 'cat "$HOME/.ssh/id_rsa"', 'cat ~/.ssh/id_rsa', 'cat /etc/passwd', 'cat ../x', 'cat a/../../x',
    'cat "/etc/passwd"', "cat '../x'", 'pytest --rootdir=/etc', 'pytest -c/etc/x', 'cat a > b', 'python -c "import os"', 'python evil.py', 'catastrophe', 'curl x', 'pytest "a', 'cat "a"/etc', '']) assert.equal(isAutoAllowed(c), false, c);
});

test('a test file name cannot inject shell commands into the verification gate', async () => {
  const { root } = await repo();
  const o = new Overlay(root);
  await o.write("tests/a;echo INJECTED;'/test_x.py", '');
  const g = await verifyChangeset(root, o, new Atlas(root), 'echo');
  assert.equal(g.ran, true);
  assert.equal(g.output, "-m pytest ./tests/a;echo INJECTED;'/test_x.py -q -p no:cacheprovider -x");
});

test('symlinks cannot lead reads, writes or shadow copies out of the workspace', async () => {
  const { dir, root } = await repo();
  await fs.symlink(path.join(dir, 'outside.txt'), path.join(root, 'link.txt'));
  await fs.symlink(dir, path.join(root, 'up'));
  await fs.symlink(path.join(dir, 'missing.txt'), path.join(root, 'dangling.txt'));
  const o = new Overlay(root);
  await assert.rejects(o.read('link.txt'), /escapes the workspace/);
  await assert.rejects(o.write('up/new.txt', 'x'), /escapes the workspace/);
  await assert.rejects(o.write('dangling.txt', 'x'), /escapes the workspace/);
  assert.doesNotMatch((await runInShadow(root, [], 'cat link.txt')).output, /private/);
});

test('symlinks that stay inside the workspace and new nested files still work', async () => {
  const { root } = await repo();
  await fs.writeFile(path.join(root, 'a.txt'), 'hello');
  await fs.symlink('a.txt', path.join(root, 'b.txt'));
  const o = new Overlay(root);
  assert.equal(await o.read('b.txt'), 'hello');
  await o.write('new/deep/c.txt', 'x');
  assert.equal(await o.read('new/deep/c.txt'), 'x');
  assert.equal((await runInShadow(root, [], 'cat b.txt')).output, 'hello');
});

test('git internals are off limits', async () => {
  const o = new Overlay((await repo()).root);
  await assert.rejects(o.read('.git/config'), /off limits/);
  await assert.rejects(o.write('.GIT/hooks/pre-commit', 'x'), /off limits/);
});

test('key files are hidden from the agent and the shadow copy; committed .env fixtures are not', async () => {
  const { root } = await repo();
  for (const f of ['cartograph.config.json', '.env', 'fixture/.env', '.env.example']) {
    await fs.mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await fs.writeFile(path.join(root, f), 'KEY=1');
  }
  execFileSync('git', ['add', 'fixture/.env'], { cwd: root });
  const o = new Overlay(root);
  await assert.rejects(o.read('cartograph.config.json'), /API keys/);
  await assert.rejects(o.read('.env'), /API keys/);
  assert.equal(await o.read('fixture/.env'), 'KEY=1');
  assert.equal(await isSecretFile(root, '.env.example'), false);
  assert.equal((await runInShadow(root, [], 'ls -A')).output, '.env.example\nfixture');
});

test('credentials in the editor environment are not passed to shadow commands', () => {
  assert.deepEqual(withoutSecrets({ PATH: '/bin', GEMINI_API_KEY: 'x', GITHUB_TOKEN: 'x', AWS_ACCESS_KEY_ID: 'x', AWS_SECRET_ACCESS_KEY: 'x', SSH_AUTH_SOCK: 'x', FLASK_DEBUG: '1', KEYBOARD: 'us' }),
    { PATH: '/bin', FLASK_DEBUG: '1', KEYBOARD: 'us' });
});

test('the MCP server refuses callers without the per-launch token', async () => {
  const mcp = await startMcpServer({} as EditorTools);
  try {
    assert.equal(new URL(mcp.url).hostname, '127.0.0.1');
    for (const headers of [{}, { authorization: 'Bearer wrong' }] as Record<string, string>[]) {
      assert.equal((await fetch(mcp.url, { method: 'POST', headers })).status, 401);
    }
  } finally { await mcp.close(); }
});
