import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { NAV_PAGES } from './navCatalog.ts';
import { decideOrbOpen } from './orbOpen.ts';
import { ROUTE_BY_PAGE, searchOrbDestinations } from './orbTabs.ts';

const destinations = NAV_PAGES.filter((p) => ROUTE_BY_PAGE[p.key]).map((p) => ({
  label: p.label,
  subtitle: p.subtitle,
  route: ROUTE_BY_PAGE[p.key],
  needsLeague: p.leagueScoped,
  pro: Boolean(p.pro),
}));
const sleeper = { league_id: '123456', league_name: 'Dynasty Dudes' };
const espn = { league_id: 'espn:99:2026', league_name: 'Imported' };
const NO_LEAGUE = { league: null };

test('over the whole menu: a row that needs a league, opened with no league, shows the prompt; the others just open', () => {
  assert.ok(destinations.length >= 10);
  for (const d of destinations) {
    const d1 = decideOrbOpen({ route: d.route, needsLeague: Boolean(d.needsLeague), ...NO_LEAGUE, savedLeagues: [] });
    if (d.needsLeague) assert.deepEqual(d1, { kind: 'prompt', otherSitesOnly: false }, d.label);
    else assert.deepEqual(d1, { kind: 'open', league: null }, d.label);
  }
});

test('every search hit (pages and their tabs) is covered the same way', () => {
  const hits = new Map<string, ReturnType<typeof searchOrbDestinations>[number]>();
  for (const d of destinations) for (const h of searchOrbDestinations(destinations, d.label)) hits.set(h.key, h);
  for (const d of destinations) for (const tab of NAV_PAGES.find((p) => p.label === d.label)?.tabs ?? []) {
    for (const h of searchOrbDestinations(destinations, `${d.label} ${tab.label}`)) hits.set(h.key, h);
  }
  assert.ok(hits.size > destinations.length, 'tabs are searchable too');
  for (const h of hits.values()) {
    const none = decideOrbOpen({ route: h.route, needsLeague: h.needsLeague, league: null, savedLeagues: [] });
    assert.equal(none.kind, h.needsLeague ? 'prompt' : 'open', h.label);
  }
});

test('a league in view, the last one used or a saved one opens the page; imported leagues only open what they support', () => {
  const inView = { leagueId: 'L1', leagueName: 'In view' };
  assert.deepEqual(decideOrbOpen({ route: 'MyTeam', needsLeague: true, league: inView, savedLeagues: [] }), { kind: 'open', league: inView });
  assert.deepEqual(decideOrbOpen({ route: 'MyTeam', needsLeague: true, league: null, savedLeagues: [sleeper] }), { kind: 'open', league: { leagueId: '123456', leagueName: 'Dynasty Dudes' } });
  // Only an imported league, on a page imports cannot feed: the prompt says so instead of "you have no league".
  const unsupported = destinations.find((d) => d.needsLeague && decideOrbOpen({ route: d.route, needsLeague: true, league: null, savedLeagues: [espn] }).kind === 'prompt');
  assert.ok(unsupported, 'some league page is not available for imported leagues');
  assert.deepEqual(decideOrbOpen({ route: unsupported!.route, needsLeague: true, league: null, savedLeagues: [espn] }), { kind: 'prompt', otherSitesOnly: true });
});

test('the orb no longer sends a league-less tap to Home (a no-op when Home is open)', () => {
  const orb = readFileSync(join(process.cwd(), 'src/components/GmOrb.tsx'), 'utf8');
  assert.ok(!orb.includes("popTo('Home')"));
  assert.ok(orb.includes('decideOrbOpen('));
  assert.ok(orb.includes('promptNoLeague('));
});
