import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffLines, applyHunks, hunkPositions, countLines } from '../src/changeset/diff';

const a = ['def f():', '    """Doc."""', '    x = 1', '    return x', ''];
const b = ['def f():', '    """Doc, updated."""', '    x = 1', '    y = 2', '    return x + y', ''];

test('finds two separate hunks', () => {
  const h = diffLines(a, b);
  assert.equal(h.length, 2);
  assert.deepEqual(h[0], { id: 0, oldStart: 1, oldLines: ['    """Doc."""'], newLines: ['    """Doc, updated."""'] });
});

test('accepting every hunk reproduces the new text; rejecting every hunk the old', () => {
  const h = diffLines(a, b);
  assert.deepEqual(applyHunks(a, h, () => true), b);
  assert.deepEqual(applyHunks(a, h, () => false), a);
});

test('per-hunk decisions are independent', () => {
  const h = diffLines(a, b);
  const mixed = applyHunks(a, h, x => x.id === 0);
  assert.equal(mixed[1], '    """Doc, updated."""');
  assert.equal(mixed[3], '    return x');
});

test('hunk positions shift with earlier accepted hunks', () => {
  const h = diffLines(['a', 'b', 'c'], ['a', 'x', 'y', 'b', 'z']);
  assert.deepEqual(hunkPositions(h, () => true), [1, 4]);
});

test('identical input has no hunks', () => assert.equal(diffLines(a, a).length, 0));

test('line counts ignore unchanged lines between two distant edits', () => {
  const before = Array.from({ length: 500 }, (_, i) => `line ${i}`);
  const after = ['first', ...before, 'last'];
  assert.deepEqual(countLines(before.join('\n'), after.join('\n')), { added: 2, removed: 0 });
  assert.deepEqual(countLines(null, 'a\nb'), { added: 2, removed: 0 });
});
