import assert from 'node:assert/strict';
import { test } from 'node:test';

import { beginnerLeague, deskHeadline, deskMode, firstSteps, gameViews, leagueView, movesPanel, moveDestination, movePlayer, movesToShow, newEventsFor, playerViews, pollIntervalMs, standingLine, tint } from './deskView.ts';
import type { DeskGlance, DeskLive, DeskMoves } from './deskTypes.ts';

const NOW = Date.parse('2026-12-27T15:00:00Z');
const league = (extra: object = {}) => ({ league_id: 'L1', league_name: 'Sunday Regulars', record: { standings_available: true, standing_rank: 3, team_count: 12, playoff_status: 'Playoff seed #3', record_label: '8-4' }, ...extra });

test('mode: beginner and new answers are beginner, the rest advanced', () => {
  assert.equal(deskMode('beginner'), 'beginner');
  assert.equal(deskMode('new_to_fantasy'), 'beginner');
  assert.equal(deskMode('advanced'), 'advanced');
  assert.equal(deskMode(null), 'advanced');
});

test('standing line uses the server words and falls back to the record', () => {
  assert.equal(standingLine(league().record), '8-4, 3rd of 12, playoff seed #3');
  assert.equal(standingLine({ standings_available: false, record_label: '0-0' }), '0-0');
  assert.equal(standingLine(null), null);
});

test('league view: score only once a game started, green only when winning, kickoff otherwise', () => {
  const live = leagueView({ ...league(), matchup: { status: 'live', result: 'winning', points: 98.7, opponent_points: 95.1 } }, NOW);
  assert.equal(live.mine, '98.7');
  assert.equal(live.leading, true);
  assert.equal(live.trailing, null);
  const pre = leagueView({ ...league(), matchup: { status: 'pregame', next_kickoff_at: '2026-12-27T18:20:00Z' } }, NOW);
  assert.equal(pre.mine, null);
  assert.ok(pre.trailing);
  assert.equal(leagueView({ ...league(), matchup: { status: 'bye' } }, NOW).trailing, 'Bye week');
  assert.equal(leagueView(league(), NOW).mine, null);
});

test('headline order: event, live league, kickoff, move, result, then a fallback line, never empty', () => {
  const liveFeed: DeskLive = { state: 'live', events: [{ id: 'e1', noticed_at: '2026-12-27T14:59:00Z', player_id: 'p', name: 'R. Rice', team: 'KC', headline: 'R. Rice: touchdown', leagues: [{ league_id: 'L1', league_name: 'Sunday Regulars', side: 'mine', points: 7.4, effect: 'helps_you' }] }] };
  const glance: DeskGlance = { leagues: [{ ...league(), matchup: { status: 'live', result: 'winning', points: 98.7, opponent_points: 95.1 } }] };
  const moves: DeskMoves = { state: 'moves', moves: [{ id: 'm', league_id: 'L1', league_name: 'Sunday Regulars', kind: 'lineup', headline: 'Start C. Lamb', reason: 'A.J. Brown is out' }] };
  const e = deskHeadline({ glance, moves, live: liveFeed, now: NOW, glanceLoaded: true });
  assert.equal(e.kind, 'event');
  assert.equal(e.lead, '+7.4');
  assert.equal(e.flashTeam, 'KC');
  assert.equal(deskHeadline({ glance, moves, live: { state: 'live' }, now: NOW, glanceLoaded: true }).kind, 'live');
  const pre: DeskGlance = { leagues: [{ ...league(), matchup: { status: 'pregame', next_kickoff_at: '2026-12-27T18:00:00Z' } }] };
  assert.equal(deskHeadline({ glance: pre, moves, live: null, now: NOW, glanceLoaded: true }).kind, 'kickoff');
  assert.equal(deskHeadline({ glance: { leagues: [league()] }, moves, live: null, now: NOW, glanceLoaded: true }).kind, 'move');
  const fin: DeskGlance = { leagues: [{ ...league(), matchup: { status: 'final', result: 'losing', points: 80, opponent_points: 90 } }] };
  const r = deskHeadline({ glance: fin, moves: null, live: null, now: NOW, glanceLoaded: true });
  assert.equal(r.kind, 'result');
  assert.match(r.title, /lost/);
  for (const input of [
    { glance: { leagues: [] }, moves: null, live: null },
    { glance: { leagues: [] }, moves: null, live: { state: 'offseason' } },
    { glance: { leagues: [league()] }, moves: { state: 'all_clear' }, live: null },
  ] as const) {
    const h = deskHeadline({ ...input, now: NOW, glanceLoaded: true } as never);
    assert.ok(h.title.length > 0);
  }
});

test('no glance at all says so plainly instead of claiming everything is fine', () => {
  const h = deskHeadline({ glance: null, moves: null, live: null, now: NOW, glanceLoaded: false });
  assert.equal(h.kind, 'unavailable');
});

test('an event that helps your opponent does not flash and says so', () => {
  const live: DeskLive = { state: 'live', events: [{ id: 'e', player_id: 'p', name: 'X', team: 'DAL', headline: 'X: touchdown', leagues: [{ league_id: 'L1', league_name: 'Work League', side: 'opponent', points: 6, effect: 'helps_opponent' }] }] };
  const h = deskHeadline({ glance: { leagues: [league()] }, moves: null, live, now: NOW, glanceLoaded: true });
  assert.equal(h.flashTeam, null);
  assert.match(h.detail, /That helps them/);
  assert.equal(h.lead, null);
});

test('withdrawn events are not the headline', () => {
  const live: DeskLive = { state: 'live', withdrawn_ids: ['e'], events: [{ id: 'e', player_id: 'p', headline: 'gone', leagues: [{ league_id: 'L1', league_name: 'A', side: 'mine' }] }] };
  assert.notEqual(deskHeadline({ glance: { leagues: [league()] }, moves: null, live, now: NOW, glanceLoaded: true }).kind, 'event');
});

test('games: live first, full feed beats the legacy list, no score before kickoff', () => {
  const live: DeskLive = { games: [
    { game_id: 'a', away: 'JAX', home: 'DAL', state: 'before', kickoff_at: '2026-12-27T19:20:00Z', home_score: null, away_score: null },
    { game_id: 'b', away: 'TEN', home: 'LV', state: 'live', label: '7:59, 4th', away_score: 3, home_score: 16, your_starters: [{ player_id: 'x', name: 'B. Bowers' }] },
  ] };
  const v = gameViews(live, { nfl_games: [{ away: 'SF', home: 'KC', state: 'in' }] }, NOW);
  assert.deepEqual(v.map((g) => g.id), ['b', 'a']);
  assert.equal(v[0].awayScore, '3');
  assert.equal(v[1].awayScore, null);
  const legacy = gameViews(null, { nfl_games: [{ away: 'SF', home: 'KC', state: 'in', away_score: 9, home_score: 13, label: '10:41, 4th' }] }, NOW);
  assert.equal(legacy[0].status, '10:41, 4th');
  assert.deepEqual(gameViews(null, null, NOW), []);
});

test('players: one row per player, live first, short names', () => {
  const rows = playerViews([
    { ...league(), playing_today: [{ player_id: '1', name: 'Rashee Rice', status: 'live', points: 12.6, team: 'KC' }, { player_id: '2', name: 'C. Lamb', status: 'upcoming', kickoff_at: '2026-12-27T20:00:00Z' }] },
    { ...league(), league_id: 'L2', playing_today: [{ player_id: '1', name: 'Rashee Rice', status: 'live', points: 10, team: 'KC' }] },
  ], NOW);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].name, 'R. Rice');
  assert.equal(rows[0].points, '12.6');
  assert.equal(rows[1].points, null);
});

test('moves panel hides without a read and says all clear instead of a bare zero', () => {
  assert.equal(movesPanel(null), null);
  assert.equal(movesPanel({ state: 'unavailable' }), null);
  assert.deepEqual(movesPanel({ state: 'all_clear' }), { count: 0, first: null, note: 'Nothing needs you' });
  assert.equal(movesPanel({ state: 'moves', open_count: 3, moves: [{ id: 'a', league_id: 'L', league_name: 'N', kind: 'lineup', headline: 'Start C. Lamb' }] })?.count, 3);
});

test('move destination follows the kind', () => {
  const base = { league_id: 'L', league_name: 'N' };
  assert.equal(moveDestination({ ...base, kind: 'lineup' }).name, 'Matchup');
  assert.equal(moveDestination({ ...base, kind: 'waiver', route: 'waivers' }).name, 'Waivers');
  assert.equal(moveDestination({ ...base, kind: 'trade', route: 'trade_hub' }).name, 'Trades');
});

test('polling uses the hint, never faster than 15 s, none without one', () => {
  assert.equal(pollIntervalMs(null), null);
  assert.equal(pollIntervalMs(0), null);
  assert.equal(pollIntervalMs(5), 15000);
  assert.equal(pollIntervalMs(30), 30000);
});

test('new events: only unseen ones that help you', () => {
  const live: DeskLive = { state: 'live', events: [
    { id: 'a', player_id: '1', leagues: [{ league_id: 'L', league_name: 'N', side: 'mine', effect: 'helps_you' }] },
    { id: 'b', player_id: '2', leagues: [{ league_id: 'L', league_name: 'N', side: 'opponent', effect: 'helps_opponent' }] },
  ] };
  assert.deepEqual(newEventsFor(new Set(), live).map((e) => e.id), ['a']);
  assert.deepEqual(newEventsFor(new Set(['a']), live), []);
});

test('beginner: one matchup and first steps that exist', () => {
  assert.equal(beginnerLeague([league(), { ...league(), league_id: 'L2', matchup: { points: 5, opponent_points: 4 } }])?.league_id, 'L2');
  assert.equal(beginnerLeague([]), null);
  assert.deepEqual(firstSteps(false).map((s) => s.key), ['connect', 'sample', 'practice']);
  assert.deepEqual(firstSteps(true).map((s) => s.key), ['guide', 'practice']);
});

test('Today button: last league if still yours, else the first, none without leagues', async () => {
  const { todayTarget } = await import('./deskView.ts');
  const ls = [{ league_id: 'A', league_name: 'Alpha' }, { league_id: 'B', league_name: 'Bravo' }];
  assert.deepEqual(todayTarget(ls, 'B'), { leagueId: 'B', leagueName: 'Bravo' });
  assert.deepEqual(todayTarget(ls, 'gone'), { leagueId: 'A', leagueName: 'Alpha' });
  assert.deepEqual(todayTarget(ls, null), { leagueId: 'A', leagueName: 'Alpha' });
  assert.equal(todayTarget([], 'A'), null);
});

test('moves: the leagues read stands in while the server has no moves list, and never over a real answer', () => {
  const glance = { leagues: [{ league_id: 'L', league_name: 'War Room', waiver: { player_id: '99', name: 'Oronde Gadsden', team: 'LAC', position: 'TE', reason: 'Best stash.' }, trade: { headline: 'Trade idea', partner_team_name: 'Sam' } }] };
  const fall = movesToShow(null, glance, true);
  assert.equal(fall.ranked, false);
  assert.deepEqual(fall.list.map((m) => m.headline), ['Pick up O. Gadsden', 'Trade idea']);
  assert.deepEqual(movePlayer(fall.list[0], glance, null), { id: '99', name: 'Oronde Gadsden', team: 'LAC', position: 'TE' });
  assert.equal(movePlayer(fall.list[1], glance, null), null);
  assert.deepEqual(movesToShow({ state: 'all_clear', moves: [] }, glance, false), { list: [], ranked: true });
  assert.deepEqual(movesToShow(null, glance, false).list, []);
});

test('a move without a team gets it from the leagues read', () => {
  const glance = { leagues: [{ league_id: 'L', league_name: 'W', playing_today: [{ player_id: '7', name: 'A B', team: 'KC', position: 'WR' }] }] };
  assert.equal(movePlayer({ id: 'x', league_id: 'L', league_name: 'W', kind: 'lineup', headline: 'Start A. B', players: [{ player_id: '7', name: 'A B' }] }, glance, null)?.team, 'KC');
});

test('tint reads both team colour formats, so a photo card is never grey for a known team', () => {
  assert.equal(tint('#003594', 0.85), 'rgba(0, 53, 148, 0.85)');
  assert.equal(tint('hsl(210 50% 40%)', 0.3), 'hsla(210, 50%, 40%, 0.3)');
  assert.equal(tint(null, 0.4), 'rgba(255,255,255,0.1)');
});
