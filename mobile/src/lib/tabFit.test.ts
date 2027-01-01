import test from 'node:test';
import assert from 'node:assert/strict';
import { TAB_FONT_MAX, TAB_FONT_MIN, tabFontSize, tabsOverflow } from './tabFit.ts';

test('keeps 15 when the labels fit', () => {
  assert.equal(tabFontSize(358, ['Overview', 'Stats', 'News']), TAB_FONT_MAX);
});

test('shrinks for a crowded row but never under 13', () => {
  const size = tabFontSize(300, ['Overview', 'Trades', 'Waivers', 'Standings']);
  assert.ok(size < TAB_FONT_MAX && size >= TAB_FONT_MIN);
  assert.equal(tabFontSize(200, ['A long label', 'Another long one', 'And a third', 'Fourth tab']), TAB_FONT_MIN);
});

test('answers 15 before the row is measured', () => {
  assert.equal(tabFontSize(0, ['Stats']), TAB_FONT_MAX);
});

test('scrolls only when even 13 does not fit', () => {
  assert.equal(tabsOverflow(358, ['Overview', 'Stats', 'News']), false);
  assert.equal(tabsOverflow(300, ['Overview', 'Trades', 'Waivers', 'Standings', 'Rankings', 'History']), true);
  assert.equal(tabsOverflow(0, ['Stats']), false);
});
