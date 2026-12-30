import assert from 'node:assert/strict';
import { test } from 'node:test';

import { headerChipsFor, setHeaderChips } from './headerChips.ts';

test('each page keeps its own header facts: pages stay mounted, so one never shows on another', () => {
  setHeaderChips('trades-1', [{ key: 'ideas', text: '3 trade ideas' }]);
  assert.deepEqual(headerChipsFor('trades-1').map((c) => c.text), ['3 trade ideas']);
  assert.deepEqual(headerChipsFor('team-1'), []);
  setHeaderChips('team-1', null);
  assert.equal(headerChipsFor('trades-1').length, 1, 'another page leaving does not clear them');
  setHeaderChips('trades-1', [{ key: 'ideas', text: ' ' }]);
  assert.deepEqual(headerChipsFor('trades-1'), [], 'an empty fact is no fact');
});

test('the same facts again keep the same list, so the header does not redraw', () => {
  setHeaderChips('a', [{ key: 'k', text: 'One' }]);
  const first = headerChipsFor('a');
  setHeaderChips('a', [{ key: 'k', text: 'One' }]);
  assert.equal(headerChipsFor('a'), first);
  setHeaderChips('a', null);
});
