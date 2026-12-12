import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { searchTerms } from '../bibliography/finder.js';
import { pairURL, selectPair } from '../bibliography/selection.js';

test('queries use the same spellings as the passage index', () => {
  const examples = JSON.parse(readFileSync(new URL('./spellings.json', import.meta.url)));
  for (const [query, expected] of examples) assert.deepEqual(searchTerms(query), expected, query);
});

const seed = { id: 'a', neighbors: { words: [{ id: 'b' }], references: [{ id: 'c' }] } };
const papers = new Map([seed, { id: 'b' }, { id: 'c' }, { id: 'd' }].map((p) => [p.id, p]));
const notes = new Map([['a', [{ id: 'b' }]]]);

for (const [name, request, expected] of [
  ['explicit comparison', { by: 'checked', neighbor: 'b' }, ['checked', 'b', false]],
  ['missing mode', { by: 'topic' }, ['words', 'b', false]],
  ['old pair in a different list', { by: 'words', neighbor: 'c' }, ['references', 'c', false]],
  ['old pair outside the lists', { by: 'paper', neighbor: 'd' }, ['words', 'd', true]],
  ['unknown paper in a pair', { by: 'words', neighbor: 'missing' }, ['words', 'b', false]]
]) {
  test(name, () => {
    const state = selectPair(papers, notes, { paper: 'a', ...request });
    assert.deepEqual([state.mode, state.neighbor, state.linked], expected);
    const url = pairURL('https://example.org/?layout=full&q=foo#methods', state, true);
    assert.equal(url.hash, '');
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      paper: 'a',
      by: state.linked ? 'paper' : state.mode,
      neighbor: state.neighbor
    });
    assert.deepEqual(selectPair(papers, notes, Object.fromEntries(url.searchParams)), state);
  });
}
