// Run with: node --experimental-strip-types --test src/lib/simScrollMemory.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { simRememberScroll, simScrollKey, simScrollToRestore } from './simScroll.ts';

const key = simScrollKey({ view: 'game', stage: 'week', tab: 'team', week: 4, status: 'in_season' });
const other = simScrollKey({ view: 'game', stage: 'week', tab: 'home', week: 4, status: 'in_season' });

test('the offset is learned only while nothing is open on top and the page is not settling', () => {
  let memory = simRememberScroll(null, { y: 640, key, overlayOpen: false });
  assert.deepEqual(memory, { y: 640, key });
  memory = simRememberScroll(memory, { y: 0, key, overlayOpen: true });
  assert.deepEqual(memory, { y: 640, key });
  memory = simRememberScroll(memory, { y: 0, key, overlayOpen: false, settling: true });
  assert.deepEqual(memory, { y: 640, key });
  memory = simRememberScroll(memory, { y: 300, key, overlayOpen: false });
  assert.deepEqual(memory, { y: 300, key });
});

test('a page that lost its place is restored; a new page or a page already in place is not', () => {
  const memory = { y: 640, key };
  assert.equal(simScrollToRestore(memory, { y: 0, key }), 640);
  assert.equal(simScrollToRestore(memory, { y: 639.5, key }), null);
  assert.equal(simScrollToRestore(memory, { y: 700, key }), null);
  assert.equal(simScrollToRestore(memory, { y: 0, key: other }), null);
  assert.equal(simScrollToRestore(null, { y: 0, key }), null);
});

test('a page change starts a fresh memory even while a pop-up is still closing', () => {
  const memory = simRememberScroll({ y: 640, key }, { y: 0, key: other, overlayOpen: true });
  assert.deepEqual(memory, { y: 0, key: other });
  assert.equal(simScrollToRestore(memory, { y: 0, key: other }), null);
});

test('picking a page from the navigator menu: the old page offset is never restored onto the new page', () => {
  // Team scrolled to 640, the menu opens (learns nothing), Players is picked and the menu closes in the same pass.
  let memory = simRememberScroll(null, { y: 640, key, overlayOpen: false });
  memory = simRememberScroll(memory, { y: 0, key: other, overlayOpen: false });
  assert.deepEqual(memory, { y: 0, key: other });
  assert.equal(simScrollToRestore(memory, { y: 0, key: other }), null);
});
