import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createDeskStore } from './deskStore.ts';
import { deskAvailability } from './deskView.ts';

const memory = () => {
  const data: Record<string, string> = {};
  return { get: async (k: string) => data[k] ?? null, set: async (k: string, v: string) => void (data[k] = v) };
};
const e = (status?: number) => Object.assign(new Error(status ? `HTTP ${status}` : 'Network request failed'), status ? { status } : {});
const glance = { leagues: [{ league_id: 'L1', league_name: 'Sunday Regulars', playing_today: [{ player_id: '1', name: 'R. Rice', status: 'live' }] }] };
const moves = { state: 'moves', open_count: 1, moves: [{ id: 'a', league_id: 'L1', league_name: 'Sunday Regulars', kind: 'lineup', headline: 'Start C. Lamb' }] };
const live = { state: 'live', games: [], poll_hint_seconds: 30 };

function run(over: { glance?: () => Promise<unknown>; moves?: () => Promise<unknown>; live?: () => Promise<unknown> }) {
  const store = createDeskStore({
    fetchGlance: (over.glance ?? (async () => glance)) as never,
    fetchMoves: (over.moves ?? (async () => moves)) as never,
    fetchLive: (over.live ?? (async () => live)) as never,
    postDone: async () => ({ ok: true }),
    storage: memory() as never,
    now: () => 1000,
  });
  return store;
}
const avail = (store: ReturnType<typeof run>) => deskAvailability(store.getState());

test('everything answers: nothing is "coming soon"', async () => {
  const s = run({});
  await s.refresh();
  const a = avail(s);
  assert.deepEqual([a.games, a.moves, a.players], ['ok', 'ok', 'ok']);
  assert.equal(a.shared, null);
});

test('both new routes 404: one calm shared line, no repeats, leagues still there', async () => {
  const s = run({ moves: async () => { throw e(404); }, live: async () => { throw e(404); }, glance: async () => ({ leagues: glance.leagues.map((l) => ({ league_id: l.league_id, league_name: l.league_name })) }) });
  await s.refresh();
  const a = avail(s);
  assert.equal(a.games, 'soon');
  assert.equal(a.moves, 'soon');
  assert.equal(a.players, 'soon');
  assert.match(a.shared ?? '', /not available right now/);
  assert.equal(a.gamesNote, null);
  assert.equal(a.movesNote, null);
  assert.equal(s.getState().snapshot.glance?.leagues?.length, 1);
  assert.equal(s.getState().failed.live, false);
});

test('one route 404: only that panel says not available', async () => {
  const s = run({ moves: async () => { throw e(404); } });
  await s.refresh();
  const a = avail(s);
  assert.equal(a.shared, null);
  assert.equal(a.moves, 'soon');
  assert.equal(a.movesNote, 'Moves are not available right now.');
  assert.equal(a.games, 'ok');
  assert.equal(a.gamesNote, null);
});

test('live 404 but the glance has its own games list: games still show', async () => {
  const s = run({ live: async () => { throw e(404); }, glance: async () => ({ ...glance, nfl_games: [{ away: 'KC', home: 'LV', state: 'in' }] }) });
  await s.refresh();
  assert.equal(avail(s).games, 'ok');
});

test('answered but fields missing: soon, not "no games" or "no moves"', async () => {
  const s = run({ live: async () => ({ state: 'live' }), moves: async () => ({}), glance: async () => ({ leagues: [{ league_id: 'L1', league_name: 'N' }] }) });
  await s.refresh();
  const a = avail(s);
  assert.deepEqual([a.games, a.moves, a.players], ['soon', 'soon', 'soon']);
  assert.ok(a.shared);
});

test('a 500 with nothing saved is an error, not "coming soon"', async () => {
  const s = run({ live: async () => { throw e(500); } });
  await s.refresh();
  const a = avail(s);
  assert.equal(a.games, 'error');
  assert.match(a.gamesNote ?? '', /could not load/);
});

test('offline (network failure, no status) is a failure, never a 404', async () => {
  const s = run({ live: async () => { throw e(); }, moves: async () => { throw e(); }, glance: async () => { throw e(); } });
  await s.refresh();
  const st = s.getState();
  assert.equal(st.missing.live || st.missing.moves || st.missing.glance, false);
  assert.equal(st.failed.live, true);
  assert.notEqual(avail(s).games, 'soon');
});

test('recovery: after a 404 the next refresh fills the panel in, no app update', async () => {
  let ready = false;
  const s = run({ live: async () => { if (!ready) throw e(404); return { state: 'live', games: [{ game_id: 'g', home: 'LV', away: 'KC' }], poll_hint_seconds: 30 }; } });
  await s.refresh();
  assert.equal(avail(s).games, 'soon');
  assert.equal(s.getState().missing.live, true);
  ready = true;
  await s.refresh(['live']);
  assert.equal(avail(s).games, 'ok');
  assert.equal(s.getState().missing.live, false);
  assert.equal(s.getState().snapshot.live?.poll_hint_seconds, 30);
});

test('before the first answer the panels are loading, not "coming soon"', () => {
  const a = deskAvailability(run({}).getState());
  assert.deepEqual([a.games, a.moves, a.players], ['loading', 'loading', 'loading']);
  assert.equal(a.shared, null);
});
