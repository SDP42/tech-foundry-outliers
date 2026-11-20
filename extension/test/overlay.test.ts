import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Overlay } from '../src/changeset/overlay';

async function repo() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'carto-ov-'));
  await fs.writeFile(path.join(root, 'a.py'), 'x = 1\ny = 2\nx = 1\n');
  return root;
}

test('edits stay in memory: reads see them, disk does not', async () => {
  const root = await repo();
  const o = new Overlay(root);
  await o.replace('a.py', 'y = 2', 'y = 3');
  assert.match(await o.read('a.py'), /y = 3/);
  assert.match(await fs.readFile(path.join(root, 'a.py'), 'utf8'), /y = 2/);
  assert.equal(o.changedFiles().length, 1);
});

test('ambiguous anchors are rejected', async () => {
  const o = new Overlay(await repo());
  await assert.rejects(o.replace('a.py', 'x = 1', 'x = 9'), /ambiguous/);
});

test('missing anchors are rejected with the nearest real lines', async () => {
  const o = new Overlay(await repo());
  await assert.rejects(o.replace('a.py', 'y = 5', 'y = 6'), /Closest lines: L2: y = 2/);
});

test('paths outside the workspace are refused', async () => {
  const o = new Overlay(await repo());
  await assert.rejects(o.read('../etc/passwd'), /escapes the workspace/);
});

test('clear drops every staged edit', async () => {
  const o = new Overlay(await repo());
  await o.write('new.py', 'z = 1');
  o.clear();
  assert.equal(o.isEmpty, true);
});
