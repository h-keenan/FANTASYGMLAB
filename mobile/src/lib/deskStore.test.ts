import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createDeskStore, DESK_SNAPSHOT_KEY } from './deskStore.ts';

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial };
  return { data, get: async (k: string) => data[k] ?? null, set: async (k: string, v: string) => void (data[k] = v) };
}
const err404 = Object.assign(new Error('Not found'), { status: 404 });
const err500 = Object.assign(new Error('boom'), { status: 500 });
const mk = (over: object = {}, storage = memory()) =>
  createDeskStore({
    fetchGlance: async () => ({ leagues: [{ league_id: 'L', league_name: 'N' }] }),
    fetchMoves: async () => ({ state: 'moves', open_count: 1, moves: [{ id: 'a', league_id: 'L', league_name: 'N', kind: 'lineup', headline: 'Start C. Lamb' }] }),
    fetchLive: async () => ({ state: 'quiet', games: [] }),
    postDone: async () => ({ ok: true }),
    storage: storage as never,
    now: () => 1000,
    ...over,
  });

test('refresh fills the snapshot and saves it', async () => {
  const storage = memory();
  const store = mk({}, storage);
  await store.refresh();
  assert.equal(store.getState().snapshot.glance?.leagues?.length, 1);
  assert.equal(store.getState().loaded.live, true);
  assert.ok(storage.data[DESK_SNAPSHOT_KEY]);
});

test('a 404 hides the part (cleared, marked missing), a 500 keeps saved data and marks failed', async () => {
  const store = mk({ fetchLive: async () => { throw err404; }, fetchMoves: async () => { throw err500; } });
  await store.refresh();
  const s = store.getState();
  assert.equal(s.snapshot.live, null);
  assert.equal(s.missing.live, true);
  assert.equal(s.failed.live, false);
  assert.equal(s.failed.moves, true);
  assert.equal(s.snapshot.glance !== null, true);
});

test('failure after a good read keeps the saved copy', async () => {
  let fail = false;
  const store = mk({ fetchGlance: async () => { if (fail) throw err500; return { leagues: [{ league_id: 'L', league_name: 'N' }] }; } });
  await store.refresh(['glance']);
  fail = true;
  await store.refresh(['glance']);
  assert.equal(store.getState().snapshot.glance?.leagues?.length, 1);
  assert.equal(store.getState().failed.glance, true);
});

test('hydrate restores a fresh save and drops a stale one', async () => {
  const snap = { glance: { leagues: [{ league_id: 'L', league_name: 'N' }] }, glanceAt: 900, moves: null, movesAt: null, live: { state: 'quiet' }, liveAt: -1e12 };
  const store = mk({}, memory({ [DESK_SNAPSHOT_KEY]: JSON.stringify(snap) }));
  await store.hydrate();
  assert.equal(store.getState().snapshot.glance?.leagues?.length, 1);
  assert.equal(store.getState().snapshot.live, null);
  assert.equal(store.getState().hydrated, true);
});

test('checking a move off is instant and rolls back when the server refuses', async () => {
  const store = mk({ postDone: async () => { throw err500; } });
  await store.refresh(['moves']);
  const p = store.setMoveDone('a', true);
  assert.equal(store.getState().snapshot.moves?.moves?.[0].done, true);
  assert.equal(await p, false);
  assert.equal(store.getState().snapshot.moves?.moves?.[0].done, undefined);
  const ok = mk({});
  await ok.refresh(['moves']);
  assert.equal(await ok.setMoveDone('a', true), true);
  assert.equal(ok.getState().snapshot.moves?.state, 'all_done');
});

const TWO_MOVES = {
  state: 'moves', open_count: 2,
  moves: [
    { id: 'a', league_id: 'L', league_name: 'N', kind: 'lineup', headline: 'Start one' },
    { id: 'b', league_id: 'L', league_name: 'N', kind: 'lineup', headline: 'Start two' },
  ],
};

test('quick check-offs are sent one after another', async () => {
  const log: string[] = [];
  let active = 0;
  const store = mk({
    fetchMoves: async () => TWO_MOVES,
    postDone: async (id: string) => {
      active += 1;
      assert.equal(active, 1);
      log.push(id);
      await new Promise((r) => setTimeout(r, 5));
      active -= 1;
      return { ok: true };
    },
  });
  await store.refresh(['moves']);
  const results = await Promise.all([store.setMoveDone('a', true), store.setMoveDone('b', true)]);
  assert.deepEqual(results, [true, true]);
  assert.deepEqual(log, ['a', 'b']);
});

test('a refused check-off puts back only its own move', async () => {
  const store = mk({
    fetchMoves: async () => TWO_MOVES,
    postDone: async (id: string) => {
      if (id === 'a') throw err500;
      return { ok: true };
    },
  });
  await store.refresh(['moves']);
  const results = await Promise.all([store.setMoveDone('a', true), store.setMoveDone('b', true)]);
  assert.deepEqual(results, [false, true]);
  const moves = store.getState().snapshot.moves?.moves ?? [];
  assert.equal(moves.find((m) => m.id === 'a')?.done, undefined);
  assert.equal(moves.find((m) => m.id === 'b')?.done, true);
  assert.equal(store.getState().snapshot.moves?.open_count, 1);
});
