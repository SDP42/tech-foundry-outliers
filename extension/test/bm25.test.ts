import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BM25, tokenize } from '../src/atlas/bm25';

test('splits snake_case and camelCase identifiers and keeps the joined form', () => {
  const t = tokenize('get_debug_flag parseHTTPHeader');
  assert.ok(t.includes('get_debug_flag'));
  assert.ok(t.includes('debug') && t.includes('flag'));
  assert.ok(t.includes('parse'));
});

test('drops stop words and stems plurals', () => {
  const t = tokenize('the commands are registered');
  assert.ok(!t.includes('the') && !t.includes('are'));
  assert.ok(t.includes('command'));
});

test('ranks the document that matches more query terms first', () => {
  const docs = [tokenize('def routes_command show routes'), tokenize('def config_command print config json'), tokenize('unrelated text')];
  const hits = new BM25(docs).search(tokenize('config json command'));
  assert.equal(hits[0][0], 1);
  assert.ok(!hits.some(([i]) => i === 2));
});
