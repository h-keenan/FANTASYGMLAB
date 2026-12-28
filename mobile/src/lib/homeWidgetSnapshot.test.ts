import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  buildHomeWidgetSnapshot,
  formatDeadline,
  initialsOf,
  injurySeverity,
  parseHomeWidgetsFlag,
  pickLeague,
  shortTeamName,
  STALE_GAME_DAY_MS,
  STALE_OTHER_MS,
  type AlertsInput,
  type BuildInput,
  type Fetched,
  type MatchupInput,
  type MovesInput,
} from './homeWidgetSnapshot.ts';
import { parseWidgetLink, leagueRef } from './homeWidgetLinks.ts';

const leagues = [
  { league_id: '1001', league_name: 'Sunday Regulars' },
  { league_id: '2002', league_name: 'Second League' },
];
const SUNDAY = new Date(2026, 11, 27, 16, 12).getTime(); // Sun
const WEDNESDAY = new Date(2026, 11, 23, 9, 5).getTime();

const matchupOk: MatchupInput = {
  week: 16,
  game_state: 'live',
  my_team: { team_name: 'River Rovers', wins: 9, losses: 5, ties: 0 },
  opponent: { team_name: 'Granite Owls', wins: 8, losses: 6, ties: 0 },
  real_comparison: { my_points: 57.7, opponent_points: 49 },
  win_probability: { available: true, probability: 0.62 },
};
const movesOk: MovesInput = {
  state: 'moves',
  moves: [
    {
      league_id: '1001',
      league_name: 'Sunday Regulars',
      kind: 'lineup',
      headline: 'Start T. Marsh over D. Pike',
      reason: 'Pike is Questionable and Marsh has the better matchup this week.',
      players: [{ name: 'Tyler Marsh' }, { name: 'Dan Pike' }],
      deadline: { at: new Date(2026, 11, 27, 13, 0).toISOString() },
      route: 'matchup',
    },
  ],
};
const alertsOk: AlertsInput = {
  items: [
    { title: 'D. Pike is Questionable', read: false, event_type: 'injury' },
    { title: 'Waiver add: R. Vance', read: false },
    { title: 'Old read item', read: true },
    { title: 'Trade interest in your WR depth', read: false },
  ],
};
const ok = <T,>(data: T): Fetched<T> => ({ status: 'ok', data });

function input(over: Partial<BuildInput> = {}): BuildInput {
  return {
    now: SUNDAY,
    signedIn: true,
    leagues,
    lastLeagueId: null,
    matchup: ok(matchupOk),
    moves: ok(movesOk),
    alerts: ok(alertsOk),
    previous: null,
    ...over,
  };
}

test('league rule: last opened league if still saved, else the first saved league, else none', () => {
  assert.equal(pickLeague(leagues, '2002')?.league_id, '2002');
  assert.equal(pickLeague(leagues, '9999')?.league_id, '1001');
  assert.equal(pickLeague(leagues, null)?.league_id, '1001');
  assert.equal(pickLeague([], '1001'), null);
});

test('signed in with a game: every widget has its board content', () => {
  const s = buildHomeWidgetSnapshot(input());
  assert.equal(s.signedIn, true);
  assert.equal(s.updatedAt, SUNDAY);
  assert.equal(s.matchup?.state, 'ok');
  assert.equal(s.matchup?.leagueName, 'Sunday Regulars');
  assert.equal(s.matchup?.week, 16);
  assert.equal(s.matchup?.myScore, '57.7');
  assert.equal(s.matchup?.oppScore, '49.0');
  assert.equal(s.matchup?.myRecord, '9-5');
  assert.equal(s.matchup?.myShort, 'Rovers');
  assert.equal(s.matchup?.oppShort, 'Owls');
  assert.equal(s.matchup?.winPct, 62);
  assert.equal(s.matchup?.marginLine, 'Leading by 8.7');
  assert.equal(s.move?.state, 'ok');
  assert.equal(s.move?.kindLabel, 'Lineup');
  assert.equal(s.move?.headline, 'Start T. Marsh over D. Pike');
  assert.deepEqual(s.move?.initials, ['TM', 'DP']);
  assert.equal(s.move?.deadlineText, 'Sun 1:00 PM');
  assert.equal(s.alerts?.state, 'ok');
  assert.equal(s.alerts?.newCount, 3);
  assert.deepEqual(s.alerts?.items?.map((i) => i.title), ['D. Pike is Questionable', 'Waiver add: R. Vance', 'Trade interest in your WR depth']);
  assert.deepEqual(s.alerts?.items?.map((i) => i.injury), ['questionable', null, null]);
});

test('uses the last opened league for matchup and alerts', () => {
  const s = buildHomeWidgetSnapshot(input({ lastLeagueId: '2002' }));
  assert.equal(s.matchup?.leagueName, 'Second League');
  assert.equal(s.alerts?.leagueName, 'Second League');
  assert.equal(parseWidgetLink(s.matchup?.link)?.ref, leagueRef('2002'));
  assert.equal(parseWidgetLink(s.alerts?.link)?.ref, leagueRef('2002'));
});

test('win chance only when the server gives one; otherwise the margin line alone', () => {
  const none = buildHomeWidgetSnapshot(input({ matchup: ok({ ...matchupOk, win_probability: { available: false } }) }));
  assert.equal(none.matchup?.winPct, undefined);
  assert.equal('winPct' in (none.matchup ?? {}), false);
  assert.equal(none.matchup?.marginLine, 'Leading by 8.7');
  const missing = buildHomeWidgetSnapshot(input({ matchup: ok({ ...matchupOk, win_probability: null }) }));
  assert.equal(missing.matchup?.winPct, undefined);
  const nan = buildHomeWidgetSnapshot(input({ matchup: ok({ ...matchupOk, win_probability: { available: true, probability: NaN } }) }));
  assert.equal(nan.matchup?.winPct, undefined);
});

test('margin wording: trailing and tied', () => {
  const t = buildHomeWidgetSnapshot(input({ matchup: ok({ ...matchupOk, real_comparison: { my_points: 40, opponent_points: 50.25 } }) }));
  assert.equal(t.matchup?.marginLine, 'Trailing by 10.3');
  const tie = buildHomeWidgetSnapshot(input({ matchup: ok({ ...matchupOk, real_comparison: { my_points: 40, opponent_points: 40 } }) }));
  assert.equal(tie.matchup?.marginLine, 'Tied');
});

test('state: no leagues', () => {
  const s = buildHomeWidgetSnapshot(input({ leagues: [], matchup: { status: 'failed' }, alerts: { status: 'failed' } }));
  assert.equal(s.matchup?.state, 'no_leagues');
  assert.equal(s.move?.state, 'no_leagues');
  assert.equal(s.alerts?.state, 'no_leagues');
  assert.equal(s.matchup?.link, 'fantasygmlab://widget/add-league');
});

test('state: no game now (no real score comparison yet)', () => {
  const s = buildHomeWidgetSnapshot(input({ now: WEDNESDAY, matchup: ok({ ...matchupOk, real_comparison: null, game_state: null }) }));
  assert.equal(s.matchup?.state, 'no_game');
  assert.equal(s.matchup?.leagueName, 'Sunday Regulars');
  assert.equal(s.matchup?.myScore, undefined);
});

test('state: server lacks the route -> coming soon, per widget', () => {
  const s = buildHomeWidgetSnapshot(input({ matchup: { status: 'missing' }, moves: { status: 'missing' }, alerts: ok(alertsOk) }));
  assert.equal(s.matchup?.state, 'coming_soon');
  assert.equal(s.move?.state, 'coming_soon');
  assert.equal(s.alerts?.state, 'ok');
});

test('state: all clear for moves and for alerts', () => {
  const s = buildHomeWidgetSnapshot(input({ moves: ok({ state: 'all_clear', moves: [] }), alerts: ok({ items: [] }) }));
  assert.equal(s.move?.state, 'all_clear');
  assert.equal(s.alerts?.state, 'all_clear');
  const done = buildHomeWidgetSnapshot(input({ moves: ok({ ...movesOk, moves: [{ ...movesOk.moves![0], done: true }] }) }));
  assert.equal(done.move?.state, 'all_clear');
});

test('a failed fetch keeps the previous part with its own old time; with nothing before it is not ready', () => {
  const first = buildHomeWidgetSnapshot(input({ now: SUNDAY }));
  const later = buildHomeWidgetSnapshot(
    input({ now: SUNDAY + 3600_000, matchup: { status: 'failed' }, moves: { status: 'failed' }, alerts: { status: 'failed' }, previous: first }),
  );
  assert.deepEqual(later.matchup, first.matchup);
  assert.equal(later.matchup?.at, SUNDAY);
  assert.equal(later.updatedAt, SUNDAY + 3600_000);
  const cold = buildHomeWidgetSnapshot(input({ matchup: { status: 'failed' }, moves: { status: 'failed' }, alerts: { status: 'failed' } }));
  assert.equal(cold.matchup?.state, 'not_ready');
  assert.equal(cold.move?.state, 'not_ready');
  assert.equal(cold.alerts?.state, 'not_ready');
});

test('signed out: nothing about any league is in the snapshot', () => {
  const prev = buildHomeWidgetSnapshot(input());
  const s = buildHomeWidgetSnapshot(input({ signedIn: false, previous: prev }));
  assert.deepEqual(Object.keys(s).sort(), ['signedIn', 'staleAfterMs', 'updatedAt', 'v']);
  assert.equal(s.signedIn, false);
  assert.ok(!JSON.stringify(s).includes('Sunday Regulars'));
});

test('account switch: a snapshot from a signed-out marker is never reused as data', () => {
  const marker = buildHomeWidgetSnapshot(input({ signedIn: false }));
  const s = buildHomeWidgetSnapshot(input({ matchup: { status: 'failed' }, previous: marker }));
  assert.equal(s.matchup?.state, 'not_ready');
});

test('Free vs Pro: follows the server, adds no gate of its own', () => {
  const pro: MovesInput = {
    state: 'moves',
    moves: [
      { league_id: '1001', league_name: 'Sunday Regulars', kind: 'waiver', headline: 'Add R. Vance', route: 'waivers' },
      { league_id: '1001', league_name: 'Sunday Regulars', kind: 'trade', headline: 'Offer WR for RB' },
    ],
  };
  const p = buildHomeWidgetSnapshot(input({ moves: ok(pro) }));
  assert.equal(p.move?.kindLabel, 'Waiver');
  assert.equal(parseWidgetLink(p.move?.link)?.page, 'waivers');
  // A Free account: the server sends the lineup kinds only and lists the locked kinds; a stray locked one is dropped.
  const free = buildHomeWidgetSnapshot(input({ moves: ok({ ...pro, locked_kinds: ['waiver', 'trade'] }) }));
  assert.equal(free.move?.state, 'all_clear');
  const trade = buildHomeWidgetSnapshot(input({ moves: ok({ state: 'moves', moves: [pro.moves![1]] }) }));
  assert.equal(parseWidgetLink(trade.move?.link)?.page, 'trade_hub');
});

test('a move for a league the user no longer has is ignored', () => {
  const s = buildHomeWidgetSnapshot(input({ moves: ok({ state: 'moves', moves: [{ ...movesOk.moves![0], league_id: 'zzz' }] }) }));
  assert.equal(s.move?.state, 'all_clear');
});

test('a deadline in the past still carries its instant so the widget can hide it', () => {
  const s = buildHomeWidgetSnapshot(input());
  assert.equal(s.move?.deadlineAt, new Date(2026, 11, 27, 13, 0).getTime());
});

test('stale limit: 2 hours on game days, 12 hours otherwise', () => {
  assert.equal(buildHomeWidgetSnapshot(input({ now: SUNDAY })).staleAfterMs, STALE_GAME_DAY_MS);
  assert.equal(buildHomeWidgetSnapshot(input({ now: WEDNESDAY, matchup: ok({ ...matchupOk, game_state: null }) })).staleAfterMs, STALE_OTHER_MS);
  assert.equal(buildHomeWidgetSnapshot(input({ now: WEDNESDAY, matchup: ok({ ...matchupOk, game_state: 'pregame' }) })).staleAfterMs, STALE_GAME_DAY_MS);
});

test('only the shown fields: no ids, tokens, emails or the word live in the written JSON', () => {
  const json = JSON.stringify(buildHomeWidgetSnapshot(input()));
  assert.ok(!/1001|2002/.test(json.replace(/[0-9a-f]{8}/g, '')), 'league ids must not appear');
  assert.ok(!/token|email|password|secret|user_id|league_id|player_id|alert_key/i.test(json));
  assert.ok(!/\blive\b/i.test(json));
  assert.ok(json.length < 2000, `snapshot is small (${json.length} bytes)`);
});

test('helpers', () => {
  assert.equal(shortTeamName('River Rovers'), 'Rovers');
  assert.equal(shortTeamName('Cheetahs'), 'Cheetahs');
  assert.equal(initialsOf('Tyler Marsh'), 'TM');
  assert.equal(initialsOf('T. Marsh'), 'TM');
  assert.equal(initialsOf('Cher'), 'C');
  assert.equal(formatDeadline(new Date(2026, 11, 27, 13, 0).getTime()), 'Sun 1:00 PM');
  assert.equal(formatDeadline(new Date(2026, 11, 24, 0, 5).getTime()), 'Thu 12:05 AM');
  assert.equal(injurySeverity('D. Pike is Questionable'), 'questionable');
  assert.equal(injurySeverity('D. Pike ruled out Sunday'), 'out');
  assert.equal(injurySeverity('Waiver add: R. Vance'), null);
  assert.equal(parseHomeWidgetsFlag(undefined), false);
  assert.equal(parseHomeWidgetsFlag('0'), false);
  assert.equal(parseHomeWidgetsFlag('1'), true);
});

// The Swift models (iOS) and the Kotlin reader (Android) are not compiled by these tests, so at least check that the
// field names they read are the ones this file writes.
function swiftFields(src: string, struct: string): string[] {
  const body = new RegExp(`struct ${struct}: Codable \\{([\\s\\S]*?)\\n\\}`).exec(src)?.[1] ?? '';
  return [...body.matchAll(/^\s*let (\w+):/gm)].map((m) => m[1]).sort();
}

test('Swift models list exactly the fields the snapshot writes', () => {
  const swift = readFileSync(
    join(import.meta.dirname, '..', '..', 'native', 'home-widgets', 'ios', 'widgets', 'FantasyDeskHomeWidgetShared.swift'),
    'utf8',
  );
  const s = buildHomeWidgetSnapshot(input());
  assert.deepEqual(swiftFields(swift, 'HWSnapshot'), Object.keys(s).sort());
  assert.deepEqual(swiftFields(swift, 'HWMatchup'), Object.keys(s.matchup!).sort());
  assert.deepEqual(swiftFields(swift, 'HWMove'), Object.keys(s.move!).sort());
  assert.deepEqual(swiftFields(swift, 'HWAlerts'), Object.keys(s.alerts!).sort());
  assert.deepEqual(swiftFields(swift, 'HWAlertRow'), Object.keys(s.alerts!.items![0]).sort());
});

test('Kotlin reads only fields the snapshot can write', () => {
  const kt = readFileSync(
    join(import.meta.dirname, '..', '..', 'native', 'home-widgets', 'android', 'kotlin', 'HomeWidgetRenderer.kt'),
    'utf8',
  );
  const s = buildHomeWidgetSnapshot(input());
  const known = new Set([
    ...Object.keys(s),
    ...Object.keys(s.matchup!),
    ...Object.keys(s.move!),
    ...Object.keys(s.alerts!),
    ...Object.keys(s.alerts!.items![0]),
  ]);
  const read = [...kt.matchAll(/(?:opt\w+|has|s)\((?:p, )?"(\w+)"/g)].map((m) => m[1]);
  assert.ok(read.length > 20);
  for (const key of read) assert.ok(known.has(key), `Kotlin reads "${key}" which the snapshot never writes`);
});
