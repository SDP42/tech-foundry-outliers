import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ModelRelay, RelayExhaustedError, type RelayEvent } from '../src/trueforge/relay';

const cfg = { firstTokenTimeoutMs: 1000, retriesPerLink: 1, backoffMs: 1, circuitOpenMs: 60_000, rateLimitWaitMs: 1, rateLimitRetries: 2 };
const sig = () => new AbortController().signal;

test('falls back to the next model after retries', async () => {
  const tried: string[] = [];
  const events: RelayEvent[] = [];
  const r = new ModelRelay(cfg, () => ['a', 'b']);
  const out = await r.run(async m => { tried.push(m); if (m === 'a') throw new Error('400 API key not valid'); return m; }, e => events.push(e), sig());
  assert.equal(out, 'b');
  assert.deepEqual(tried, ['a', 'a', 'b']);
  assert.ok(events.some(e => e.kind === 'relayed'));
});

test('waits out rate limits on the same model before moving on', async () => {
  const tried: string[] = [];
  let n = 0;
  const r = new ModelRelay(cfg, () => ['a', 'b']);
  const out = await r.run(async m => { tried.push(m); if (m === 'a' && n++ < 2) throw new Error('Request failed (429): quota'); return m; }, () => {}, sig());
  assert.equal(out, 'a');
  assert.deepEqual(tried, ['a', 'a', 'a']);
});

test('a failed model is skipped on the next request (circuit breaker)', async () => {
  const r = new ModelRelay(cfg, () => ['a', 'b']);
  await r.run(async m => { if (m === 'a') throw new Error('down'); return m; }, () => {}, sig());
  const tried: string[] = [];
  await r.run(async m => { tried.push(m); return m; }, () => {}, sig());
  assert.deepEqual(tried, ['b']);
});

test('reports every reason when all models fail', async () => {
  const r = new ModelRelay(cfg, () => ['a', 'b']);
  await assert.rejects(r.run(async () => { throw new Error('boom'); }, () => {}, sig()), (e: unknown) => e instanceof RelayExhaustedError && e.reasons.length === 4);
});

test('never relays after the user applied changes (noRelay)', async () => {
  const tried: string[] = [];
  const r = new ModelRelay(cfg, () => ['a', 'b']);
  await assert.rejects(r.run(async m => { tried.push(m); throw Object.assign(new Error('late failure'), { noRelay: true }); }, () => {}, sig()));
  assert.deepEqual(tried, ['a']);
});
