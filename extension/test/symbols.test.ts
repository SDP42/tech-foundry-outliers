import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pythonChunks, docChunks } from '../src/atlas/symbols';

const py = [
  'import os',
  '',
  '@decorator',
  'def top(a, b):',
  '    """Top level."""',
  '    return a + b',
  '',
  'class Box:',
  '    def open(self):',
  '        return 1',
  '',
  'X = 1',
].join('\n');

test('python outline includes decorators, methods with qualnames, and module code', () => {
  const c = pythonChunks('m.py', py);
  const top = c.find(x => x.name === 'top')!;
  assert.equal(top.startLine, 3); // decorator line included
  assert.equal(top.endLine, 6);
  assert.equal(top.doc, 'Top level.');
  assert.ok(c.find(x => x.qualname === 'Box.open' && x.kind === 'method'));
  const mod = c.find(x => x.kind === 'module')!;
  assert.match(mod.text, /import os/);
  assert.match(mod.text, /X = 1/);
});

test('rst sections are split by underlined headings', () => {
  const rst = 'Title\n=====\n\nIntro text.\n\nSection Two\n-----------\n\nBody.\n';
  const c = docChunks('d.rst', rst);
  assert.deepEqual(c.map(x => x.name), ['Title', 'Section Two']);
});
