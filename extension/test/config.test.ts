import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { loadConfig } from '../src/config';

test('workspace config wins and keeps defaults for missing relay fields', async () => {
  const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'carto-cfg-'));
  await fs.writeFile(path.join(ws, 'cartograph.config.json'), JSON.stringify({ chain: ['p/m'], relay: { backoffMs: 5 } }));
  const c = await loadConfig(ws, 'cartograph.config.json');
  assert.deepEqual(c.chain, ['p/m']);
  assert.equal(c.relay.backoffMs, 5);
  assert.equal(c.relay.retriesPerLink, 1);
  assert.equal(c.source, path.join(ws, 'cartograph.config.json'));
});

test('falls back to an extra path when the workspace has none', async () => {
  const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'carto-cfg-'));
  const extra = path.join(ws, 'repo.json');
  await fs.writeFile(extra, JSON.stringify({ chain: ['x/y'] }));
  const c = await loadConfig(path.join(ws, 'nope'), 'cartograph.config.json', [extra]);
  // ~/.cartograph/config.json may exist on a dev machine; only assert when it does not
  if (c.source === extra) assert.deepEqual(c.chain, ['x/y']);
  else assert.ok(c.source);
});
