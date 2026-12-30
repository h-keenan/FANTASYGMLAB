// Run with: node --experimental-strip-types --test src/lib/todayHome.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { gameViews, keyPlayersGameId, sameGame, serverGameId } from './deskView.ts';
import { dayGamesToViews, lineupMeterRows, moveGauges, otherLeagueRows, outlookRows, playerFactsById, projectionCaption, strengthRings } from './todayHome.ts';

test('facts: first real number wins, missing numbers stay null', () => {
  const facts = playerFactsById([
    [{ player_id: 'a', overall_rating: 96, projection: { point_estimate: 18.64 }, tier: 'elite', score: null }],
    [{ player_id: 'a', overall_rating: 50, projection: { point_estimate: 1 } }, { player_id: 'b', overall_rating: null, score: 62.4 }],
  ]);
  assert.deepEqual(facts.get('a'), { ovr: 96, proj: 18.64, tier: 'elite', value: null });
  assert.deepEqual(facts.get('b'), { ovr: null, proj: null, tier: null, value: 62.4 });
});

test('gauges: a player the server sent nothing for gets no gauge, never a zero', () => {
  const facts = playerFactsById([[{ player_id: 'a', overall_rating: 96, projection: { point_estimate: 18.6 } }]]);
  const g = moveGauges([{ key: 'a', id: 'a', name: 'Puka Nacua' }, { key: 'x', id: 'x', name: 'T. Hill' }, { key: 'n', id: null, name: 'No Id' }], facts, { named: true, withValue: false });
  assert.equal(g.length, 1);
  assert.deepEqual(g[0], { key: 'a', name: 'P. Nacua', ovr: 96, proj: '18.6', value: null, tier: null });
});

test('gauges: the older server (no ratings, no projections) yields none, and the decision tier alone is still a real number', () => {
  assert.deepEqual(moveGauges([{ key: 'a', id: 'a', name: 'A B' }], new Map(), { named: false, withValue: true }), []);
  const g = moveGauges([{ key: 'a', id: 'a', name: 'A B', tier: 'starter' }], new Map(), { named: false, withValue: true });
  assert.equal(g[0].tier, 'starter');
  assert.equal(g[0].ovr, null);
});

const player = (o: object) => ({ player_id: 'p', name: 'Rome Odunze', position: 'WR', team: 'CHI', slot: 'WR', injury_status: null, game_opponent: 'GB', game_is_home: true, game_kickoff_at: null, ...o });

test('lineup meters: points vs projection, amber while behind, green at or above, none without a projection', () => {
  const rows = lineupMeterRows({
    my_team: {
      starters: [
        player({ player_id: '1', game_status: 'in_progress', game_started: true, actual_points: 6, projection: { point_estimate: 12 } }),
        player({ player_id: '2', game_status: 'final', game_started: true, actual_points: 16.1, projection: { point_estimate: 14 } }),
        player({ player_id: '3', game_status: 'scheduled', projection: { point_estimate: 10 } }),
        player({ player_id: '4', game_status: 'scheduled', projection: null }),
      ],
    },
    opponent: null,
  } as never);
  assert.deepEqual(rows.map((r) => [r.points, r.proj, r.fill, r.onPace]), [[6, 12, 0.5, false], [16.1, 14, 1, true], [null, 10, 0, null], [null, null, null, null]]);
  assert.equal(projectionCaption(rows[0]), 'proj 12.0');
  assert.equal(projectionCaption(rows[2]), 'projected');
  assert.equal(projectionCaption(rows[3]), null);
});

test('strength rings: the server room rank wins; with only slot ranks the first starter slot is shown by name, never averaged', () => {
  const rings = strengthRings(
    [{ position: 'QB', rank: 3, of: 12 }],
    {
      positions: [
        { position: 'QB', slot_ranks: [{ slot: 'QB1', rank: 9, of: 12 }] },
        { position: 'WR', slot_ranks: [{ slot: 'WR1', rank: 2, of: 12 }, { slot: 'WR2', rank: 9, of: 12 }] },
        { position: 'RB', slot_ranks: [] },
      ],
    },
  );
  assert.deepEqual(rings.map((r) => [r.position, r.rank, r.of, r.fill, r.caption]), [['QB', 3, 12, 82, '3rd of 12'], ['WR', 2, 12, 91, 'WR1 2nd of 12']]);
  assert.deepEqual(strengthRings(null, null), []);
  assert.deepEqual(strengthRings([{ position: 'QB', rank: 1, of: 1 }], { positions: [{ position: 'QB', slot_ranks: [{ rank: 1, of: 1 }] }] }), []);
});

test('outlook rows: only ranks the server sent, for my roster', () => {
  const teams = [
    { roster_id: '1', draft_capital_rank: 4, age_rank: null },
    { roster_id: '2', draft_capital_rank: 1, age_rank: 2 },
    { roster_id: '3', draft_capital_rank: 2, age_rank: 1 },
  ];
  assert.deepEqual(outlookRows(teams, '1').map((r) => [r.key, r.rank, r.of]), []);
  assert.deepEqual(outlookRows(teams, 2).map((r) => [r.key, r.rank, r.of, r.fill]), [['capital', 1, 3, 100], ['age', 2, 3, 50]]);
  assert.deepEqual(outlookRows(teams, '9'), []);
  assert.deepEqual(outlookRows(null, '1'), []);
});

test('score strip: games with a score show it, upcoming ones do not, made-up sample games are dropped', () => {
  const views = dayGamesToViews([
    { key: 'a', away: { code: 'KC', score: 21 }, home: { code: 'LV', score: 10 }, status: 'Q3 8:12', state: 'live' },
    { key: 'b', away: { code: 'DAL', score: 0 }, home: { code: 'PHI', score: 0 }, status: '4:08 PM', state: 'upcoming' },
    { key: 'c', away: { code: 'XX', score: 1 }, home: { code: 'YY', score: 2 }, status: 'Final', state: 'final', fictional: true },
  ]);
  assert.equal(views.length, 2);
  assert.deepEqual([views[0].awayScore, views[0].homeScore, views[0].live], ['21', '10', true]);
  assert.deepEqual([views[1].awayScore, views[1].homeScore, views[1].status], [null, null, '4:08 PM']);
});

test('other leagues: skips the current one; the older glance (record only) still gives a complete row', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  const rows = otherLeagueRows(
    {
      leagues: [
        { league_id: '1', league_name: 'Here', record: { record_label: '8-4' } },
        { league_id: '2', league_name: 'Work League', record: { record_label: '6-6', standing_rank: 5, team_count: 12, standings_available: true } },
        { league_id: '3', league_name: 'Dynasty Bros', record: { record_label: '4-8' }, matchup: { points: 77.5, opponent_points: 91.3, result: 'losing' } },
      ],
    },
    '1',
    now,
  );
  assert.deepEqual(rows.map((r) => [r.name, r.standing, r.state, r.mine]), [['Work League', '6-6, 5th of 12', null, null], ['Dynasty Bros', '4-8', 'behind', '77.5']]);
});

test('score strip: a card keeps its state, score, label and kickoff, so the tapped game never opens as Upcoming', () => {
  const [v] = dayGamesToViews([{ key: 'JAX-WAS', away: { code: 'JAX', score: 24 }, home: { code: 'WAS', score: 17 }, status: 'Final', state: 'final', kickoffAt: '2026-12-27T18:00:00Z' }]);
  assert.deepEqual([v.game.state, v.game.away_score, v.game.home_score, v.game.scores_available, v.game.kickoff_at], ['final', 24, 17, true, '2026-12-27T18:00:00Z']);
  const reopened = gameViews({ games: [v.game] }, null, Date.parse('2026-12-28T00:00:00Z'))[0];
  assert.deepEqual([reopened.status, reopened.final, reopened.awayScore, reopened.homeScore], ['Final', true, '24', '17']);
  const [liveCard] = dayGamesToViews([{ key: 'a', away: { code: 'KC', score: 3 }, home: { code: 'LV', score: 0 }, status: 'Q3 4:10', state: 'live' }]);
  assert.equal(gameViews({ games: [liveCard.game] }, null, 0)[0].status, 'Q3 4:10');
});

test('score strip: the server id is built only when the season and week are known', () => {
  const g = [{ key: 'JAX-WAS', away: { code: 'JAX', score: null }, home: { code: 'WAS', score: null }, status: null, state: 'upcoming' as const }];
  assert.equal(dayGamesToViews(g, { season: 2026, week: 8 })[0].id, '2026_08_JAX_WAS');
  assert.equal(keyPlayersGameId(dayGamesToViews(g, { season: 2026, week: 8 })[0].id), '2026_08_JAX_WAS');
  for (const when of [undefined, { season: null, week: 8 }, { season: 2026, week: null }]) {
    assert.equal(keyPlayersGameId(dayGamesToViews(g, when)[0].id), null);
  }
  assert.equal(serverGameId(2026, 8, 'jax', 'was'), '2026_08_JAX_WAS');
  assert.equal(keyPlayersGameId('legacy_JAX_WAS'), null);
});

test('games are matched by their teams, not by id, and JAC is JAX', () => {
  assert.equal(sameGame({ away: 'JAC', home: 'WAS' }, { away: 'JAX', home: 'WAS' }), true);
  assert.equal(sameGame({ away: 'JAX', home: 'WAS' }, { away: 'WAS', home: 'JAX' }), false);
});
