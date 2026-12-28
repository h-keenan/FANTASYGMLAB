import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildWidgetLink, leagueRef, parseWidgetLink, resolveWidgetLink, type OwnLeague } from './homeWidgetLinks.ts';

const mine: OwnLeague[] = [
  { league_id: '1001', league_name: 'Sunday Regulars' },
  { league_id: 'espn:42:2026', league_name: 'Office League' },
];
const ctx = { signedIn: true, leagues: mine };

test('links carry a fingerprint, never the league id', () => {
  const url = buildWidgetLink('matchup', { leagueId: '1001' });
  assert.equal(url, `fantasygmlab://widget/matchup?league=${leagueRef('1001')}`);
  assert.ok(!url.includes('=1001'));
  assert.match(url, /league=[0-9a-f]{8}$/);
});

test('parse: round trip and non-widget links', () => {
  const p = parseWidgetLink(buildWidgetLink('move', { leagueId: '1001', page: 'waivers' }));
  assert.deepEqual(p, { target: 'move', ref: leagueRef('1001'), page: 'waivers' });
  assert.equal(parseWidgetLink('fantasygmlab://try/trade'), null);
  assert.equal(parseWidgetLink('fantasygmlab://gm-game?quickstart=1'), null);
  assert.equal(parseWidgetLink('https://example.com/widget/matchup'), null);
  assert.equal(parseWidgetLink(null), null);
});

test('parse: unknown target, junk values and hand-edited links are safe', () => {
  assert.deepEqual(parseWidgetLink('fantasygmlab://widget/nope?league=zzzz&to=evil'), { target: 'open', ref: null, page: null });
  assert.deepEqual(parseWidgetLink('fantasygmlab://widget'), { target: 'open', ref: null, page: null });
  assert.deepEqual(parseWidgetLink('fantasygmlab://widget/matchup?league=1001'), { target: 'matchup', ref: null, page: null });
});

test('resolve: matchup, alerts and each move page open the right screen for the user own league', () => {
  const ref = leagueRef('1001');
  const params = { leagueId: '1001', leagueName: 'Sunday Regulars' };
  assert.deepEqual(resolveWidgetLink({ target: 'matchup', ref, page: null }, ctx), { type: 'navigate', name: 'Matchup', params });
  assert.deepEqual(resolveWidgetLink({ target: 'alerts', ref, page: null }, ctx), { type: 'navigate', name: 'Alerts', params });
  assert.deepEqual(resolveWidgetLink({ target: 'move', ref, page: 'waivers' }, ctx), { type: 'navigate', name: 'Waivers', params });
  assert.deepEqual(resolveWidgetLink({ target: 'move', ref, page: 'trade_hub' }, ctx), { type: 'navigate', name: 'Trades', params });
  assert.deepEqual(resolveWidgetLink({ target: 'move', ref, page: 'matchup' }, ctx), { type: 'navigate', name: 'Matchup', params });
  assert.deepEqual(resolveWidgetLink({ target: 'move', ref, page: null }, ctx), { type: 'navigate', name: 'Matchup', params });
  const espn = resolveWidgetLink({ target: 'alerts', ref: leagueRef('espn:42:2026'), page: null }, ctx);
  assert.deepEqual(espn, { type: 'navigate', name: 'Alerts', params: { leagueId: 'espn:42:2026', leagueName: 'Office League' } });
});

test('resolve: unknown or removed league falls back to Home, never an error or someone else league', () => {
  const gone = { target: 'matchup', ref: leagueRef('9999'), page: null } as const;
  assert.deepEqual(resolveWidgetLink(gone, ctx), { type: 'home' });
  assert.deepEqual(resolveWidgetLink({ target: 'matchup', ref: null, page: null }, ctx), { type: 'home' });
  // The user removed the league after the widget was written.
  assert.deepEqual(resolveWidgetLink({ target: 'alerts', ref: leagueRef('1001'), page: null }, { signedIn: true, leagues: [] }), { type: 'home' });
});

test('resolve: leagues that could not be loaded cannot be verified, so league links fall back to Home', () => {
  assert.deepEqual(
    resolveWidgetLink({ target: 'matchup', ref: leagueRef('1001'), page: null }, { signedIn: true, leagues: null }),
    { type: 'home' },
  );
});

test('resolve: signed out opens nothing (the app shows sign-in), even for a valid league ref', () => {
  assert.deepEqual(resolveWidgetLink({ target: 'matchup', ref: leagueRef('1001'), page: null }, { signedIn: false, leagues: mine }), { type: 'none' });
  assert.deepEqual(resolveWidgetLink({ target: 'add-league', ref: null, page: null }, { signedIn: false, leagues: null }), { type: 'none' });
});

test('resolve: open, add-league and refresh', () => {
  assert.deepEqual(resolveWidgetLink({ target: 'open', ref: null, page: null }, ctx), { type: 'home' });
  assert.deepEqual(resolveWidgetLink({ target: 'add-league', ref: null, page: null }, ctx), { type: 'addLeague' });
  assert.deepEqual(resolveWidgetLink({ target: 'refresh', ref: null, page: null }, ctx), { type: 'refreshOnly' });
});
