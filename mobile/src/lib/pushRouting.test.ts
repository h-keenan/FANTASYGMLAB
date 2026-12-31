// Run with: node --experimental-strip-types --test src/lib/pushRouting.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { resolvePushTapTarget } from './pushRouting.ts';

test('trade_deadline pushes open the Trades screen', () => {
  assert.deepEqual(resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'trade_deadline' }), {
    screen: 'Trades',
    leagueId: 'L1',
    leagueName: 'X',
  });
});

test('trade follow-up push routes to Trade History even without league_id', () => {
  assert.deepEqual(resolvePushTapTarget({ type: 'trade_outcome_followup', outcome_id: 'o1' }), {
    screen: 'TradeHistory',
  });
});

test('trade follow-up push with league_id still routes to Trade History', () => {
  assert.deepEqual(
    resolvePushTapTarget({
      type: 'trade_outcome_followup',
      category: 'trade_followup',
      outcome_id: 'o1',
      league_id: 'L1',
    }),
    { screen: 'TradeHistory' },
  );
});

test('player pushes deep-link to PlayerDetail', () => {
  assert.deepEqual(
    resolvePushTapTarget({
      league_id: 'L1',
      league_name: 'Dynasty One',
      category: 'injury',
      player_id: 'p9',
      player_name: 'Hurt Guy',
    }),
    { screen: 'PlayerDetail', leagueId: 'L1', leagueName: 'Dynasty One', playerId: 'p9', playerName: 'Hurt Guy' },
  );
});

test('league-level pushes route to the Dashboard landing', () => {
  assert.deepEqual(resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'top_priority' }), {
    screen: 'Dashboard',
    leagueId: 'L1',
    leagueName: 'X',
  });
});

test('lineup lock push routes to Matchup', () => {
  assert.deepEqual(
    resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'lineup_lock', player_id: 'p1' }),
    { screen: 'Matchup', leagueId: 'L1', leagueName: 'X' },
  );
});

test('waiver reminder push routes to Waivers', () => {
  assert.deepEqual(resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'waiver_reminder' }), {
    screen: 'Waivers',
    leagueId: 'L1',
    leagueName: 'X',
  });
});

test('steal-available push routes to Waivers', () => {
  assert.deepEqual(
    resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'waiver_steal', player_id: 'p9' }),
    { screen: 'Waivers', leagueId: 'L1', leagueName: 'X' },
  );
});

test('weekly roundup push opens News > My League on the Roundup tab', () => {
  assert.deepEqual(resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'weekly_roundup', week: 9 }), {
    screen: 'News',
    initialTab: 'league',
    leagueId: 'L1',
    leagueName: 'X',
    recapsTab: 'roundup',
    week: 9,
  });
  assert.deepEqual(resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'weekly_roundup' }), {
    screen: 'News',
    initialTab: 'league',
    leagueId: 'L1',
    leagueName: 'X',
    recapsTab: 'roundup',
  });
});

test('recap push opens News > My League on the Recap tab, not the dashboard', () => {
  assert.deepEqual(resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'recap' }), {
    screen: 'News',
    initialTab: 'league',
    leagueId: 'L1',
    leagueName: 'X',
    recapsTab: 'recap',
  });
});

test('Fantasy Sim week-ready push opens the Sim hub with no league', () => {
  assert.deepEqual(resolvePushTapTarget({ category: 'sim_week_ready', week: 4 }), { screen: 'GmGame' });
});

test('basketball alert pushes open My week with no league', () => {
  for (const category of ['bb_pick_voided', 'bb_lock_soon', 'bb_week_ready']) {
    assert.deepEqual(resolvePushTapTarget({ category, player_id: 'p1' }), { screen: 'Basketball' });
  }
});

test('payloads with no usable target return null', () => {
  assert.equal(resolvePushTapTarget(null), null);
  assert.equal(resolvePushTapTarget('nope'), null);
  assert.equal(resolvePushTapTarget({ category: 'watch' }), null);
});

test('injury push missing the player id falls back to the news feed, not Home', () => {
  assert.deepEqual(resolvePushTapTarget({ league_id: 'L1', league_name: 'X', category: 'injury' }), {
    screen: 'NewsFeed',
    leagueId: 'L1',
    leagueName: 'X',
  });
  assert.deepEqual(resolvePushTapTarget({ category: 'injury', player_id: 'p9' }), {
    screen: 'NewsFeed',
    leagueId: '',
    leagueName: '',
  });
});

test('Fantasy Sim league alerts open the screen they name, and nothing else', () => {
  assert.deepEqual(
    resolvePushTapTarget({ category: 'sim_leagues', league_id: 'S1', screen: 'SimLeagueTrades', params: { id: 'S1' } }),
    { screen: 'SimLeagueAlert', target: 'SimLeagueTrades', params: { id: 'S1' } },
  );
  assert.deepEqual(
    resolvePushTapTarget({ category: 'sim_leagues', screen: 'SimLobbyDetail', params: { code: 'K7QX2M' } }),
    { screen: 'SimLeagueAlert', target: 'SimLobbyDetail', params: { code: 'K7QX2M' } },
  );
  assert.deepEqual(
    resolvePushTapTarget({ category: 'sim_leagues', screen: 'SimLeagueSeason', params: { id: 'S1' } }),
    { screen: 'SimLeagueAlert', target: 'SimLeagueSeason', params: { id: 'S1' } },
  );
  assert.deepEqual(
    resolvePushTapTarget({ category: 'sim_leagues', screen: 'Friends', params: { tab: 'friends' } }),
    { screen: 'SimLeagueAlert', target: 'Friends', params: { tab: 'friends' } },
  );
  // an unknown screen, or none, lands on the leagues list
  assert.deepEqual(resolvePushTapTarget({ category: 'sim_leagues', screen: 'Settings', params: { id: 'x' } }), {
    screen: 'SimLeagueAlert',
    target: 'SimLeagues',
    params: {},
  });
  assert.deepEqual(resolvePushTapTarget({ category: 'sim_leagues' }), { screen: 'SimLeagueAlert', target: 'SimLeagues', params: {} });
});
