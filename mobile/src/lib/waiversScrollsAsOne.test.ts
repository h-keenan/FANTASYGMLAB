import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Guard: on Waivers the header module, tabs and filters are the list's own header and scroll with it, never a fixed strip above the list. */
const source = readFileSync(join(import.meta.dirname, '../screens/WaiversScreen.tsx'), 'utf8');

test('the page head is rendered inside the FlatList header, not above the list', () => {
  const list = source.indexOf('<FlatList');
  assert.ok(list > 0);
  const headerAt = source.indexOf('ListHeaderComponent={');
  assert.ok(headerAt > list);
  assert.match(source.slice(headerAt, headerAt + 200), /\{pageHead\}/);
  // Nothing of the head is rendered between the screen root and the list.
  const rootAt = source.indexOf('<View style={[styles.container, { paddingTop: headerHeight }]}>');
  const between = source.slice(rootAt, list);
  for (const part of ['<PageFamilyTabs', 'waivers-header-module', 'waiver-controls', '<LargeTitle']) assert.ok(!between.includes(part), `${part} must not sit outside the list`);
});

test('the list stays mounted while loading or failed (its header keeps the tabs and shows the skeleton or error)', () => {
  assert.match(source, /const showBody = !loading && !\(error && !freeAgents\)/);
  assert.match(source, /data=\{!showBody \? \[\]/);
});
