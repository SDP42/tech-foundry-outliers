import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partialStringField, lastCodeBlock } from '../src/inline/partialJson';

test('reads a field while it is still streaming', () => {
  assert.equal(partialStringField('{"path":"a.py","new_text":"def f():\\n    re', 'new_text'), 'def f():\n    re');
});
test('returns undefined before the field starts', () => assert.equal(partialStringField('{"path":"a.py","old', 'new_text'), undefined));
test('stops at the closing quote and unescapes', () => {
  assert.equal(partialStringField('{"new_text":"x = \\"off\\"\\tok","path":"p"}', 'new_text'), 'x = "off"\tok');
});
test('tolerates an escape split across chunks', () => assert.equal(partialStringField('{"new_text":"a\\', 'new_text'), 'a'));
test('unicode escapes', () => assert.equal(partialStringField('{"new_text":"\\u00e9"}', 'new_text'), 'é'));
test('last fenced code block', () => {
  assert.equal(lastCodeBlock('Here:\n```python\nx = 1\n```\nand\n```py\ny = 2\n```'), 'y = 2');
  assert.equal(lastCodeBlock('no code'), undefined);
});

import { proposalFromText } from '../src/inline/partialJson';
test('recovers new_text from a tool call written as text', () => {
  const reply = 'Here is the call:\n\n{"name": "propose_edit", "parameters": {"path": "a.py", "old_text": "x = 1", "new_text": "x = 2\\ny = 3"}}';
  assert.equal(proposalFromText(reply), 'x = 2\ny = 3');
});
test('streams a partial text tool call', () => assert.equal(proposalFromText('{"parameters": {"new_text": "def f(', ), 'def f('));
test('falls back to a code block', () => assert.equal(proposalFromText('Sure:\n```python\nz = 0\n```'), 'z = 0'));
