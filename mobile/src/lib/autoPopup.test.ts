import assert from 'node:assert/strict';
import { test } from 'node:test';

import { autoPopupSlot, createAutoPopupSlot, createDismissals, createLaunchCounter, localDayKey, mayAutoOpen, type DayStore } from './autoPopup.ts';

const TODAY = '2026-12-28';
const base = { hasLeague: true, launchCount: 2, dismissedDay: null, today: TODAY } as const;

function memoryStore(failWrites = false): DayStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(key) {
      return data.get(key) ?? null;
    },
    async set(key, value) {
      if (failWrites) throw new Error('disk full');
      data.set(key, value);
    },
  };
}

test('never opens by itself without a connected league', () => {
  assert.equal(mayAutoOpen({ ...base, hasLeague: false }), false);
  assert.equal(mayAutoOpen({ ...base, hasLeague: null }), false);
  assert.equal(mayAutoOpen(base), true);
});

test('never opens in the first session', () => {
  assert.equal(mayAutoOpen({ ...base, launchCount: 1 }), false);
  assert.equal(mayAutoOpen({ ...base, launchCount: null }), false);
  assert.equal(mayAutoOpen({ ...base, launchCount: 3 }), true);
});

test('closed today stays closed today, and is back tomorrow', () => {
  assert.equal(mayAutoOpen({ ...base, dismissedDay: TODAY }), false);
  assert.equal(mayAutoOpen({ ...base, dismissedDay: '2026-12-27' }), true);
});

test('only one auto pop-up per app open', () => {
  const slot = createAutoPopupSlot();
  assert.equal(slot.claim('guess-the-player'), true);
  assert.equal(slot.claim('name-match'), false);
  assert.equal(slot.claim('trade-outcome'), false);
  assert.equal(slot.claim('guess-the-player'), true);
  assert.equal(autoPopupSlot.owner(), null);
});

test('a close is remembered across a reload and survives a failed write', async () => {
  const store = memoryStore();
  const first = createDismissals(store);
  await first.set('guess-the-player', TODAY);
  const afterReload = createDismissals(store);
  assert.equal(await afterReload.get('guess-the-player'), TODAY);
  assert.equal(await afterReload.get('name-match'), null);

  const broken = createDismissals(memoryStore(true));
  await broken.set('guess-the-player', TODAY);
  assert.equal(broken.peek('guess-the-player'), TODAY);
  assert.equal(await broken.get('guess-the-player'), TODAY);
});

test('app opens are counted once per process', async () => {
  const store = memoryStore();
  const launches = createLaunchCounter(store);
  assert.equal(await launches.bump(), 1);
  assert.equal(await launches.bump(), 1);
  const nextOpen = createLaunchCounter(store);
  assert.equal(await nextOpen.bump(), 2);
});

test('local day key is the calendar day', () => {
  assert.equal(localDayKey(new Date(2026, 11, 8, 23, 59)), '2026-12-08');
});
