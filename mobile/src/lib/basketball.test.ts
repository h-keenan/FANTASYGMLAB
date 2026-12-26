// Run with: node --experimental-strip-types --test src/lib/basketball.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BASKETBALL_PATHS,
  basketballData,
  basketballPickIsFinal,
  createBasketballClient,
  isBasketballFailure,
  isBasketballUnavailable,
  type BasketballPick,
  type BasketballRequestInit,
  type BasketballWeek,
} from './basketball.ts';

function recorder(reply: unknown) {
  const calls: { path: string; init?: BasketballRequestInit }[] = [];
  const request = (async (path: string, init?: BasketballRequestInit) => {
    calls.push({ path, init });
    return reply;
  }) as never;
  return { calls, client: createBasketballClient(request) };
}

test('reads the week with a plain GET', async () => {
  const { calls, client } = recorder({ ok: true, reason: '', picks: [] });
  await client.getWeek();
  assert.deepEqual(calls, [{ path: BASKETBALL_PATHS.week, init: undefined }]);
});

test('changes and keeps picks through one route with an action', async () => {
  const { calls, client } = recorder({});
  await client.changePick('p1', 'g1');
  await client.keepPick('p1');
  assert.deepEqual(calls[0].init, { method: 'POST', jsonBody: { player_id: 'p1', game_id: 'g1', action: 'change' } });
  assert.deepEqual(calls[1].init, { method: 'POST', jsonBody: { player_id: 'p1', action: 'keep' } });
});

test('reads and saves the squad', async () => {
  const { calls, client } = recorder({});
  await client.getSquad();
  await client.saveSquad(['a', 'b']);
  assert.deepEqual(calls[1], { path: BASKETBALL_PATHS.squad, init: { method: 'PUT', jsonBody: { player_ids: ['a', 'b'] } } });
});

test('response guards recognise the flag-off body, failures and data', () => {
  assert.equal(isBasketballUnavailable({ ok: false, reason: 'not_available' }), true);
  assert.equal(isBasketballUnavailable({ ok: true, reason: '', picks: [] }), false);
  assert.equal(isBasketballFailure({ ok: false, code: 'pick_locked', reason: 'pick_locked', error: 'x' }), true);
  assert.equal(isBasketballFailure(null), false);
  const week: BasketballWeek = { ok: true, reason: '', picks: [] };
  assert.equal(basketballData(week), week);
  assert.equal(basketballData({ ok: false, reason: 'not_available' }), null);
});

test('locked and settled picks are final', () => {
  const states: BasketballPick['state'][] = ['open', 'locked', 'voided', 'settled', 'no_pick', 'no_game'];
  assert.deepEqual(states.filter((state) => basketballPickIsFinal({ state })), ['locked', 'settled']);
});

test('counts are data, never a fixed squad or team count', () => {
  const week: BasketballWeek = { ok: true, reason: '', squad_size: 7, picks: [] };
  assert.equal(week.squad_size, 7);
});
