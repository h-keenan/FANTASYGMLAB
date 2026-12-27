// Run with: node --experimental-strip-types --test src/lib/deskSync.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cacheGlance, readCachedGlance, readLocalLayout, reconcileLayout, saveLayoutChange, type DeskKeyValueStore } from './deskSync.ts';
import { defaultDeskLayout, editableSections, toggleSection, type DeskLayout } from './deskSections.ts';
import { deskScreenState } from './desk.ts';

function memory(): DeskKeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v) };
}
const failing = async () => {
  throw new Error('offline');
};

test('a change is kept on the device first, even when the upload fails (offline)', async () => {
  const store = memory();
  const next = toggleSection(defaultDeskLayout(), 'news', true, 10);
  const saved = await saveLayoutChange({ store, next, now: 10, upload: failing });
  assert.equal(saved.updated_at, 10);
  const local = await readLocalLayout(store);
  assert.equal(editableSections(local as DeskLayout).find((s) => s.id === 'news')?.on, true);
});

test('reset is a change with a time, uploaded as reset', async () => {
  const store = memory();
  const uploads: unknown[] = [];
  const saved = await saveLayoutChange({ store, next: 'reset', now: 20, upload: async (l) => void uploads.push(l) });
  assert.deepEqual(uploads, [{ reset: true }]);
  assert.equal(saved.updated_at, 20);
});

test('an older server that ignores desk_layout keeps the device layout, and the upload is tried again', async () => {
  const store = memory();
  await saveLayoutChange({ store, next: toggleSection(defaultDeskLayout(), 'news', true, 30), now: 30, upload: failing });
  const uploads: DeskLayout[] = [];
  const winner = await reconcileLayout({ store, remote: undefined, upload: async (l) => void uploads.push(l) });
  assert.equal(editableSections(winner).find((s) => s.id === 'news')?.on, true);
  assert.equal(uploads.length, 1);
});

test('the newer of device and account wins, and an older device copy is not uploaded', async () => {
  const store = memory();
  await saveLayoutChange({ store, next: toggleSection(defaultDeskLayout(), 'news', true, 5), now: 5, upload: failing });
  const remote = toggleSection(defaultDeskLayout(), 'trade_ideas', false, 50);
  const uploads: DeskLayout[] = [];
  const winner = await reconcileLayout({ store, remote, upload: async (l) => void uploads.push(l) });
  assert.equal(winner.updated_at, 50);
  assert.equal(editableSections(winner).find((s) => s.id === 'trade_ideas')?.on, false);
  assert.equal(uploads.length, 0);
  assert.equal((await readLocalLayout(store))?.updated_at, 50);
});

test('an untouched account gets the default with no prompt', async () => {
  const winner = await reconcileLayout({ store: memory(), remote: null, upload: failing });
  assert.deepEqual(winner.sections, defaultDeskLayout().sections);
});

test('the last good read is kept for offline and drawn when this read fails', async () => {
  const store = memory();
  const glance = { leagues: [{ league_id: '1', league_name: 'A' }] };
  await cacheGlance(store, glance, 1);
  const cached = await readCachedGlance<typeof glance>(store);
  assert.deepEqual(cached, glance);
  assert.equal(deskScreenState({ glance: cached, loading: false, offline: true, savedLeagueCount: 1 }), 'ready');
  assert.equal(deskScreenState({ glance: null, loading: false, offline: true, savedLeagueCount: null }), 'offline');
});

test('a broken stored value is ignored, never thrown', async () => {
  const store = memory();
  store.data.set('fd.desk.layout.v1', '{nope');
  assert.equal(await readLocalLayout(store), null);
});
