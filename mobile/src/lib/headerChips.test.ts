import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

test('no shared header background: on Android the stack would draw it over the custom header', () => {
  const src = readFileSync(fileURLToPath(new URL('../navigation/screenOptions.tsx', import.meta.url).href), 'utf8');
  const shared = src.slice(src.indexOf('export function stackScreenOptions'), src.indexOf('export function pageOptions'));
  assert.ok(shared.includes('header: renderAppHeader'));
  assert.ok(!shared.includes('headerBackground'));
});
