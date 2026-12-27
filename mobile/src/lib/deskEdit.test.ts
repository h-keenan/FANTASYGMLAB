// Run with: node --experimental-strip-types --test src/lib/deskEdit.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dragDelta } from './deskEdit.ts';
import { defaultDeskLayout, editableSections, moveActions, moveSection, resetLayout, toggleSection } from './deskSections.ts';

test('a drag moves by whole rows and never past either end', () => {
  assert.equal(dragDelta(60, 56, 1, 6), 1);
  assert.equal(dragDelta(-120, 56, 3, 6), -2);
  assert.equal(dragDelta(900, 56, 4, 6), 1);
  assert.equal(dragDelta(-900, 56, 2, 6), -2);
  assert.equal(dragDelta(20, 56, 2, 6), 0);
  assert.equal(dragDelta(Number.NaN, 56, 2, 6), 0);
});

test('Move up and Move down are offered only where they can go, and do what a drag does', () => {
  const layout = defaultDeskLayout();
  const ids = editableSections(layout).map((s) => s.id);
  assert.deepEqual(moveActions(layout, ids[0]).map((a) => a.key), ['down']);
  assert.deepEqual(moveActions(layout, ids[ids.length - 1]).map((a) => a.key), ['up']);
  assert.deepEqual(moveActions(layout, ids[1]).map((a) => a.key), ['up', 'down']);
  const moved = moveSection(layout, ids[1], -1, 5);
  assert.deepEqual(editableSections(moved).slice(0, 2).map((s) => s.id), [ids[1], ids[0]]);
  assert.equal(moved.updated_at, 5);
});

test('switching a section off and resetting to default', () => {
  const off = toggleSection(defaultDeskLayout(), 'news', false, 1);
  assert.equal(editableSections(off).find((s) => s.id === 'news')?.on, false);
  const reset = resetLayout(9);
  assert.equal(editableSections(reset).find((s) => s.id === 'news')?.on, true);
  assert.equal(reset.updated_at, 9);
});
