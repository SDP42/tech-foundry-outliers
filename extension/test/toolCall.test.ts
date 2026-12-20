import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unwrapToolCall } from '../src/trueforge/toolCall';

test('direct tool calls pass through', () => {
  assert.deepEqual(unwrapToolCall({ function: { name: 'run_command', arguments: '{"command":"pytest"}' }, toolInfo: { name: 'run_command' } }),
    { name: 'run_command', args: { command: 'pytest' } });
});

test('deferred tools are unwrapped from call_tool', () => {
  const call = { function: { name: 'call_tool', arguments: '{"mcp_server":"cartograph-editor","tool_name":"propose_edit","input":{"path":"a.py","new_text":"x"}}' }, toolInfo: { name: 'propose_edit' } };
  assert.deepEqual(unwrapToolCall(call), { name: 'propose_edit', args: { path: 'a.py', new_text: 'x' } });
});

test('half-streamed or missing arguments do not throw', () => {
  assert.equal(unwrapToolCall({ function: { name: 'call_tool', arguments: '{"tool_na' } }).name, 'call_tool');
  assert.equal(unwrapToolCall(undefined).name, 'unknown');
});
