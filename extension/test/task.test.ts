import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAgentTask, type AgentTaskOptions } from '../src/agent/task';
import { ModelRelay } from '../src/trueforge/relay';

/** A run whose model call always fails, before or after the user has answered the review. */
function failingRun(submitted: boolean) {
  const tried: string[] = [];
  const down = () => { tried.push('call'); throw new Error('This model is currently experiencing high demand'); };
  const relayCfg = { firstTokenTimeoutMs: 1000, retriesPerLink: 1, backoffMs: 1, circuitOpenMs: 60_000, rateLimitWaitMs: 1, rateLimitRetries: 2 };
  const o = {
    client: new Proxy({}, { get: down }), rest: new Proxy({}, { get: down }),
    cfg: { chain: ['a', 'b'], relay: relayCfg }, relay: new ModelRelay(relayCfg, () => ['a']),
    agentFile: { name: 'agent', manifest: {} }, overlay: { clear() {}, changedFiles: () => [] },
    request: 'x', hooks: {}, signal: new AbortController().signal, submitted: () => submitted, plan: () => [],
  } as unknown as AgentTaskOptions;
  return { tried, run: () => runAgentTask(o) };
}

test('a failed closing reply after the review does not redo the task', async () => {
  const { tried, run } = failingRun(true);
  const r = await run();
  assert.equal(r.turns, 1);
  assert.equal(tried.length, 1);
});

test('the same failure before the review is retried and reported', async () => {
  const { tried, run } = failingRun(false);
  await assert.rejects(run);
  assert.equal(tried.length, 2);
});
