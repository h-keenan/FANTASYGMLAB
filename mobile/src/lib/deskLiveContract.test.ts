import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deskHeadline, gameViews, latestEvent, liveFeedNote, newEventsFor, pollIntervalMs, screenState } from './deskView.ts';
import type { DeskLive } from './deskTypes.ts';

const NOW = Date.parse('1970-01-01T00:20:00Z');

// Copied from the server's own output: modules/desk_live_feed.present() for two leagues, built from the same stat lines the
// server tests use (a 7-yard TD catch by R. Rice who is mine in L1 and the opponent's in L2; C. Lamb's fumble, the reverse).
const BOTH_SIDES: DeskLive = {
  state: 'live', events_state: 'ok', poll_hint_seconds: 30, withdrawn_ids: [],
  events: [
    { id: 'ev_744b535feb13', noticed_at: '1970-01-01T00:17:10+00:00', player_id: 'p1', name: 'R. Rice', team: 'KC', position: 'WR', kind: 'touchdown', headline: 'R. Rice: 7-yd TD catch', approx: false, corrected: false,
      leagues: [{ league_id: 'L1', league_name: 'Sunday Regulars', side: 'mine', points: 7.0, effect: 'helps_you' }, { league_id: 'L2', league_name: 'Work League', side: 'opponent', points: 6.5, effect: 'helps_opponent' }] },
    { id: 'ev_67f758f0d644', noticed_at: '1970-01-01T00:17:09+00:00', player_id: 'p2', name: 'C. Lamb', team: 'DAL', position: 'WR', kind: 'turnover', headline: 'C. Lamb lost a fumble', approx: false, corrected: false,
      leagues: [{ league_id: 'L1', league_name: 'Sunday Regulars', side: 'opponent', points: -2.0, effect: 'helps_you' }, { league_id: 'L2', league_name: 'Work League', side: 'mine', points: -2.0, effect: 'helps_opponent' }] },
  ],
};
const LEAGUE = { league_id: 'L1', league_name: 'Sunday Regulars' };
const glance = { leagues: [LEAGUE] };
const head = (live: DeskLive) => deskHeadline({ glance, moves: null, live, now: NOW, glanceLoaded: true });

test('the same player on both sides: green for the league it helps, honest about the other', () => {
  const h = head(BOTH_SIDES);
  assert.equal(h.kind, 'event');
  assert.equal(h.title, 'R. Rice: 7-yd TD catch');
  assert.equal(h.lead, '+7.0');
  assert.match(h.detail, /in Sunday Regulars/);
  assert.match(h.detail, /helps your opponent in Work League/);
  assert.equal(h.flashTeam, 'KC');
});

test('an opponent starter fumbling helps you and the lead is positive, never a minus in green', () => {
  const only = { ...BOTH_SIDES, events: [BOTH_SIDES.events![1]] };
  const h = head(only);
  assert.equal(h.lead, '+2.0');
  assert.match(h.detail, /Your opponent's player in Sunday Regulars/);
});

test('an event that only helps the opponent has no lead, no flash and honest words', () => {
  const live: DeskLive = { state: 'live', events: [{ ...BOTH_SIDES.events![0], leagues: [BOTH_SIDES.events![0].leagues![1]] }] };
  const h = head(live);
  assert.equal(h.lead, null);
  assert.equal(h.flashTeam, null);
  assert.match(h.detail, /Your opponent's player in Work League\. That helps them\./);
  assert.deepEqual(newEventsFor(new Set(), live), []);
});

test('my own fumble says it costs me', () => {
  const live: DeskLive = { state: 'live', events: [{ ...BOTH_SIDES.events![1], leagues: [BOTH_SIDES.events![1].leagues![1]] }] };
  const h = head(live);
  assert.equal(h.lead, null);
  assert.match(h.detail, /costs you points/);
  assert.equal(h.flashTeam, null);
});

test('approx events say "About", corrected events say so', () => {
  const live: DeskLive = { state: 'live', events: [{ id: 'ev_1e12a1cb4b5d', noticed_at: '1970-01-01T00:33:50+00:00', player_id: 'p1', name: 'R. Rice', team: 'KC', position: 'WR', kind: 'touchdown', headline: 'R. Rice: 2 TD catches and 90 yds', approx: true, corrected: true,
    leagues: [{ league_id: 'L1', league_name: 'Sunday Regulars', side: 'mine', points: 18.0, effect: 'helps_you' }] }] };
  const h = head(live);
  assert.equal(h.lead, 'About +18.0');
  assert.match(h.detail, /Corrected/);
});

test('a withdrawn event leaves the headline and never flashes', () => {
  // Server shape after a stat correction took the touchdown away: the id moves to withdrawn_ids, the event is gone.
  const after: DeskLive = { ...BOTH_SIDES, withdrawn_ids: ['ev_744b535feb13'], events: [BOTH_SIDES.events![1]] };
  assert.equal(latestEvent(after)?.id, 'ev_67f758f0d644');
  // Even if a stale copy still lists it, it is neither the headline nor a flash.
  const stale: DeskLive = { ...BOTH_SIDES, withdrawn_ids: ['ev_744b535feb13'] };
  assert.notEqual(latestEvent(stale)?.id, 'ev_744b535feb13');
  assert.deepEqual(newEventsFor(new Set(), stale).map((e) => e.id), ['ev_67f758f0d644']);
});

test('feed states: late, warming up, missing, unavailable say so; ok and quiet say nothing', () => {
  const m = (events_state: string, message: string): DeskLive => ({ state: 'live', events_state, message });
  assert.match(liveFeedNote(m('stats_late', 'Live stats are running late. Plays shown may be behind.')) ?? '', /running late/);
  assert.match(liveFeedNote(m('warming_up', 'Watching your players. New plays will show here as they happen.')) ?? '', /Watching/);
  assert.match(liveFeedNote(m('stats_missing', 'Live stats have not arrived yet. We will show plays as soon as they do.')) ?? '', /not arrived/);
  assert.match(liveFeedNote({ state: 'live', events_state: 'unavailable' }) ?? '', /not available/);
  assert.equal(liveFeedNote({ state: 'live', events_state: 'ok' }), null);
  assert.equal(liveFeedNote({ state: 'quiet', events_state: 'quiet', message: 'No games are live right now.' }), null);
  assert.equal(liveFeedNote(null), null);
});

test('skipped leagues: imported ones are silent, failing ones are named', () => {
  const live: DeskLive = { state: 'live', events_state: 'ok', skipped_leagues: [{ league_id: 'espn:555', league_name: 'Imported', reason: 'imported_league' }, { league_id: 'L9', league_name: 'Slow League', reason: 'timed_out' }] };
  assert.match(liveFeedNote(live) ?? '', /Slow League/);
  assert.doesNotMatch(liveFeedNote(live) ?? '', /Imported/);
});

test('offseason and no_leagues: no events, no note, offseason headline', () => {
  const off: DeskLive = { state: 'offseason', message: 'No NFL games this week.', week: null, games: [], events: [], withdrawn_ids: [], skipped_leagues: [], poll_hint_seconds: null };
  assert.equal(latestEvent(off), null);
  assert.equal(liveFeedNote(off), null);
  assert.equal(head(off).kind, 'offseason');
  assert.equal(liveFeedNote({ state: 'no_leagues', message: 'Save a league to see which of your players are playing.' }), null);
  assert.equal(screenState(null, off, true, false).offseason, true);
});

test('games from week_games: scores_available false hides scores, board games show them, states map', () => {
  const live: DeskLive = { state: 'quiet', games: [
    { game_id: '2026_16_NE_BUF', home: 'BUF', away: 'NE', kickoff_at: '2026-12-27T18:00Z', state: 'live', label: 'Q2 5:00', home_score: 7, away_score: 3, scores_available: true, your_starters: [], has_your_starters: false },
    { game_id: '2026_16_JAX_DAL', home: 'DAL', away: 'JAX', kickoff_at: '2026-12-27T21:25Z', state: 'before', label: null, home_score: null, away_score: null, scores_available: true, your_starters: [{ player_id: 'p2', name: 'C. Lamb', position: 'WR', team: 'DAL', leagues: [LEAGUE] }], has_your_starters: true },
    { game_id: '2026_16_A_B', home: 'B', away: 'A', kickoff_at: '2026-12-20T18:00Z', state: 'final', label: 'Final', home_score: null, away_score: null, scores_available: false, your_starters: [], has_your_starters: false },
    { game_id: '2026_16_C_D', home: 'D', away: 'C', kickoff_at: '2026-12-27T18:00Z', state: 'halftime', label: null, home_score: 10, away_score: 13, scores_available: true, your_starters: [], has_your_starters: false },
  ] };
  const v = gameViews(live, null, NOW);
  const by = (a: string) => v.find((g) => g.away === a)!;
  assert.equal(by('NE').awayScore, '3');
  assert.equal(by('JAX').awayScore, null);
  assert.equal(by('A').awayScore, null);
  assert.equal(by('A').final, true);
  assert.equal(by('C').status, 'Halftime');
  assert.equal(by('C').live, true);
  assert.equal(by('NE').live, true);
});

test('poll hint: the server hint drives the interval, null stops polling', () => {
  assert.equal(pollIntervalMs(30), 30000);
  assert.equal(pollIntervalMs(null), null);
  assert.equal(pollIntervalMs(undefined), null);
});
