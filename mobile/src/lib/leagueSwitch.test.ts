// Run with: node --experimental-strip-types --test src/lib/leagueSwitch.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { LEAGUE_PARAM_RULES, leagueSwitchDestination } from './leagueSwitch.ts';

const target = { leagueId: 'NEW', leagueName: 'New League' };

test('a league-scoped screen keeps the screen with the new league', () => {
  assert.deepEqual(
    leagueSwitchDestination({ name: 'Waivers', params: { leagueId: 'OLD', leagueName: 'Old' } }, 'OLD', target),
    { name: 'Waivers', params: { leagueId: 'NEW', leagueName: 'New League' } },
  );
});

test('league-independent extras are kept, old-league extras are dropped', () => {
  assert.deepEqual(
    leagueSwitchDestination(
      { name: 'Trades', params: { leagueId: 'OLD', leagueName: 'Old', initialTab: 'search', tradePlayer: { player_id: '1' } } },
      'OLD',
      target,
    ),
    { name: 'Trades', params: { leagueId: 'NEW', leagueName: 'New League', initialTab: 'search' } },
  );
  assert.deepEqual(
    leagueSwitchDestination({ name: 'Teams', params: { leagueId: 'OLD', leagueName: 'Old', metric: 'age' } }, 'OLD', target),
    { name: 'Teams', params: { leagueId: 'NEW', leagueName: 'New League', metric: 'age' } },
  );
});

test('screens with old-league params, or not league-scoped, go to Dashboard', () => {
  const home = { name: 'Dashboard', params: { leagueId: 'NEW', leagueName: 'New League' } };
  assert.deepEqual(
    leagueSwitchDestination({ name: 'PickDetail', params: { leagueId: 'OLD', leagueName: 'Old', pick: {} } }, 'OLD', target),
    home,
  );
  assert.deepEqual(leagueSwitchDestination({ name: 'Portfolio' }, 'OLD', target), home);
  assert.deepEqual(leagueSwitchDestination(null, 'OLD', target), home);
  // Current route shows a different league than the one being switched from.
  assert.deepEqual(
    leagueSwitchDestination({ name: 'Waivers', params: { leagueId: 'OTHER', leagueName: 'x' } }, 'OLD', target),
    home,
  );
});

test('ESPN target: unsupported screens fall back to the Dashboard, Trades opens on Analyzer', () => {
  const espn = { leagueId: 'espn:1:2026', leagueName: 'ESPN' };
  assert.deepEqual(
    leagueSwitchDestination({ name: 'Waivers', params: { leagueId: 'OLD', leagueName: 'Old' } }, 'OLD', espn),
    { name: 'Dashboard', params: espn },
  );
  assert.deepEqual(
    leagueSwitchDestination({ name: 'Trades', params: { leagueId: 'OLD', leagueName: 'Old', initialTab: 'block' } }, 'OLD', espn),
    { name: 'Trades', params: { ...espn, initialTab: 'make' } },
  );
});

test('a switch drops every param that names something of the old league', () => {
  const old = { leagueId: 'OLD', leagueName: 'Old' };
  const dest = (name: string, extra: Record<string, unknown>) => leagueSwitchDestination({ name, params: { ...old, ...extra } }, 'OLD', target);
  assert.deepEqual(
    dest('Trades', { initialTab: 'make', offerPrefill: { send: ['1'] }, multiPrefill: [{ id: '2' }], highlightPlayerId: '3', tradePlayer: { player_id: '4' } }),
    { name: 'Trades', params: { ...target, initialTab: 'make' } },
  );
  assert.deepEqual(dest('Matchup', { plan: 'swap', out: '1', in: '2' }), { name: 'Matchup', params: target });
  assert.deepEqual(dest('Waivers', { playerId: '9', tab: 'watchlist' }), { name: 'Waivers', params: { ...target, tab: 'watchlist' } });
  assert.deepEqual(dest('Dashboard', { focus: 'alerts', fromLaunch: true, cameFrom: [old] }), { name: 'Dashboard', params: { ...target, focus: 'alerts' } });
});

/** The keys of one screen's param type in RootNavigator.tsx (top level of the object type, comments skipped). */
function routeParamKeys(source: string, screen: string): string[] {
  const start = source.search(new RegExp(`^  ${screen}: \\{`, 'm'));
  assert.ok(start >= 0, `${screen} is not in RootStackParamList`);
  const open = source.indexOf('{', start);
  let depth = 0;
  let end = open;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const body = source.slice(open + 1, end).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const keys: string[] = [];
  depth = 0;
  let token = '';
  for (const ch of body) {
    if (ch === '{' || ch === '[' || ch === '(' || ch === '<') depth += 1;
    else if (ch === '}' || ch === ']' || ch === ')' || ch === '>') depth -= 1;
    if (depth === 0 && (ch === ';' || ch === ',')) {
      const m = /^\s*([A-Za-z_]\w*)\??\s*:/.exec(token);
      if (m) keys.push(m[1]);
      token = '';
    } else token += ch;
  }
  const last = /^\s*([A-Za-z_]\w*)\??\s*:/.exec(token);
  if (last) keys.push(last[1]);
  return keys;
}

test('every param of a league-scoped route is classified keep or drop (a new param must be classified here)', () => {
  const source = readFileSync(join(import.meta.dirname, '..', 'navigation', 'RootNavigator.tsx'), 'utf8');
  for (const [screen, rule] of Object.entries(LEAGUE_PARAM_RULES)) {
    const keys = routeParamKeys(source, screen).filter((k) => k !== 'leagueId' && k !== 'leagueName');
    const classified = new Set([...rule.keep, ...rule.drop]);
    const missing = keys.filter((k) => !classified.has(k));
    assert.deepEqual(missing, [], `${screen} has params nobody classified in LEAGUE_PARAM_RULES: ${missing.join(', ')}`);
    const stale = [...classified].filter((k) => !keys.includes(k));
    assert.deepEqual(stale, [], `${screen} lists params the route no longer has: ${stale.join(', ')}`);
  }
});
