// Run with: node --experimental-strip-types --test src/lib/navTabs.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { StackActions, StackRouter, TabRouter } from '@react-navigation/routers';

import { planFooterTap } from '../navigation/footerTapPlan.ts';
import { ALL_ROUTES, ROOT_ONLY_PAGES, ROOT_STACK_ROUTES, TABS_ROUTE, TAB_ROOTS, TAB_STACK_PAGES, tabForRoute, tabStackRoutes } from '../navigation/routeTable.ts';
import { PARKED_TTL_MS, clearParkedTabs, removeRouteDeep, rootTabsRouter, tabStackRouter, tabRootRequest, tabsRouteParams } from '../navigation/tabsRouter.ts';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string) => readFileSync(join(here, rel), 'utf8');

/** The route names declared in RootNavigator's RootStackParamList (the app's one list of pages), without the Tabs host. */
function declaredRoutes(): string[] {
  const src = read('../navigation/RootNavigator.tsx');
  const block = src.slice(src.indexOf('export type RootStackParamList = {'), src.indexOf('const AppStack'));
  const names = new Set<string>();
  for (const m of block.matchAll(/^ {2}([A-Z][A-Za-z]+)\??:/gm)) names.add(m[1]);
  names.delete(TABS_ROUTE);
  return [...names];
}

test('route table: every page in RootStackParamList is in exactly one placement, and nothing else is', () => {
  const declared = declaredRoutes().sort();
  assert.ok(declared.length > 50, 'parsed the param list');
  assert.deepEqual([...ALL_ROUTES].sort(), declared);
  assert.equal(new Set(ALL_ROUTES).size, ALL_ROUTES.length, 'no page listed twice');
});

test('route table: every page has a component, and the tab roots are not registered in the root stack', () => {
  const src = read('../navigation/screens.tsx');
  const block = src.slice(src.indexOf('export const SCREEN_COMPONENTS'), src.indexOf('export const TOP_SCREEN_LOADERS'));
  const have = new Set([...block.matchAll(/^ {2}([A-Z][A-Za-z]+):/gm)].map((m) => m[1]));
  for (const name of ALL_ROUTES) assert.ok(have.has(name), `${name} has a component`);
  for (const t of TAB_ROOTS) assert.ok(!ROOT_STACK_ROUTES.includes(t.route), `${t.route} opens through the Tabs host`);
  assert.ok(ROOT_STACK_ROUTES.includes(TABS_ROUTE));
  for (const name of TAB_STACK_PAGES) assert.ok(ROOT_STACK_ROUTES.includes(name), `${name} is also reachable from the root (links, pushes)`);
});

test('route table: each tab stack has its own root first, then the league pages', () => {
  for (const t of TAB_ROOTS) {
    const names = tabStackRoutes(t.route);
    assert.equal(names[0], t.route);
    assert.deepEqual(names.slice(1), [...TAB_STACK_PAGES]);
  }
});

// ---- the root router, run for real over every route ------------------------------------------------------------------

function rootRouter() {
  const routeNames = [...ROOT_STACK_ROUTES];
  const base = StackRouter({ initialRouteName: 'Home' });
  // The routers are driven with plain objects here (their real state types are not worth reproducing in a test).
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const router: any = { ...base, ...(rootTabsRouter(base as any) as object) };
  const options: any = { routeNames, routeParamList: {}, routeGetIdList: {} };
  const initial: any = router.getInitialState(options);
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return { router, options, initial };
}
const L1 = { leagueId: '1001', leagueName: 'Sunday Regulars' };
const L2 = { leagueId: '1002', leagueName: 'Work League' };

test('every page is reachable: navigate, push and popTo by name resolve for all of them', () => {
  const { router, options, initial } = rootRouter();
  for (const name of ALL_ROUTES) {
    for (const type of ['NAVIGATE', 'PUSH', 'POP_TO'] as const) {
      const next = router.getStateForAction(initial, { type, payload: { name, params: { ...L1 } } } as never, options);
      assert.ok(next, `${type} ${name} is handled`);
      const top = next.routes[next.index];
      const tab = tabForRoute(name);
      if (tab) {
        assert.equal(top.name, TABS_ROUTE, `${name} opens through Tabs`);
        const p = top.params as { screen: string; params: { screen: string; params: unknown; pop: boolean }; lg: string };
        assert.equal(p.screen, tab.tab);
        assert.equal(p.params.screen, name);
        assert.deepEqual(p.params.params, L1);
        assert.equal(p.lg, '1001');
      } else {
        assert.equal(top.name, name, `${name} opens in the root stack`);
      }
    }
  }
});

test('every tab root can also be reached by replace (redirect pages) and the Home page is still the initial route', () => {
  const { router, options, initial } = rootRouter();
  assert.equal(initial.routes[0].name, 'Home');
  for (const t of TAB_ROOTS) {
    const next = router.getStateForAction(initial, { type: 'REPLACE', payload: { name: t.route, params: L1 }, source: initial.routes[0].key } as never, options);
    assert.ok(next);
    assert.equal(next.routes[next.index].name, TABS_ROUTE);
  }
});

test('opening a tab page twice keeps ONE Tabs route (no growing stack)', () => {
  const { router, options, initial } = rootRouter();
  let s = router.getStateForAction(initial, { type: 'NAVIGATE', payload: { name: 'Players', params: L1 } } as never, options)!;
  s = router.getStateForAction(s, { type: 'POP_TO', payload: { name: 'Waivers', params: L1 } } as never, options)!;
  s = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: 'Dashboard', params: L1 } } as never, options)!;
  assert.equal(s.routes.filter((r: { name: string }) => r.name === TABS_ROUTE).length, 1);
});

test('league switch never leaks: another league replaces the Tabs route (new key, no old state), the same league keeps it', () => {
  const { router, options, initial } = rootRouter();
  let s = router.getStateForAction(initial, { type: 'NAVIGATE', payload: { name: 'Players', params: L1 } } as never, options)!;
  const first = s.routes[s.index];
  // Pretend the Tabs host mounted and the Players tab holds a deep page of league 1001.
  s = { ...s, routes: s.routes.map((r: object) => (r === first ? { ...r, state: { index: 0, routes: [{ name: 'PlayersTab', state: { routes: [{ name: 'Players' }, { name: 'PlayerDetail' }], index: 1 } }] } } : r)) };
  const same = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: 'Trades', params: L1 } } as never, options)!;
  assert.equal(same.routes[same.index].key, first.key, 'same league keeps the Tabs route and its tabs');
  assert.ok(same.routes[same.index].state, 'and their state');
  const other = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: 'Trades', params: L2 } } as never, options)!;
  const top = other.routes[other.index];
  assert.notEqual(top.key, first.key, 'another league gets a fresh Tabs route');
  assert.equal(top.state, undefined, 'with none of the old tabs');
  assert.equal((top.params as { lg: string }).lg, '1002');
  assert.equal(other.routes.filter((r: { name: string }) => r.name === TABS_ROUTE).length, 1);
  // Navigating straight to Tabs for a league (the league switcher on a league page) follows the same rule.
  const direct = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: TABS_ROUTE, params: { lg: '1002', screen: 'PlayersTab' } } } as never, options)!;
  assert.notEqual(direct.routes[direct.index].key, first.key);
});

test('a redirect page does not stay behind: replace from inside a tab stack removes it', () => {
  const state = {
    index: 0,
    routes: [{ key: 'tabs', name: TABS_ROUTE, state: { index: 0, routes: [{ key: 'pt', name: 'PlayersTab', state: { index: 1, routes: [{ key: 'p', name: 'Players' }, { key: 'redir', name: 'LeagueDetail' }] } }] } }],
  };
  const next = removeRouteDeep(state as never, 'redir') as unknown as typeof state;
  const stack = (next.routes[0].state!.routes[0] as { state: { routes: { key: string }[]; index: number } }).state;
  assert.deepEqual(stack.routes.map((r) => r.key), ['p']);
  assert.equal(stack.index, 0);
  assert.equal(removeRouteDeep(next as never, 'p'), null, 'the only route of a stack is never removed');
});

test('tab roots are recognised only for the tab root pages and only for the four navigation actions', () => {
  assert.deepEqual(tabRootRequest({ type: 'NAVIGATE', payload: { name: 'Trades', params: { a: 1 } } } as never), { name: 'Trades', params: { a: 1 } });
  assert.equal(tabRootRequest({ type: 'NAVIGATE', payload: { name: 'PlayerDetail' } } as never), null);
  assert.equal(tabRootRequest({ type: 'GO_BACK' } as never), null);
  assert.deepEqual(tabsRouteParams('MyTeam', L1), { screen: 'TeamTab', params: { screen: 'MyTeam', params: L1, pop: true }, lg: '1001', ln: 'Sunday Regulars' });
});

test('tabs keep their state: switching tabs and back leaves each tab stack as it was', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const router: any = TabRouter({ initialRouteName: 'TodayTab' });
  const options: any = { routeNames: TAB_ROOTS.map((t) => t.tab), routeParamList: {}, routeGetIdList: {} };
  let s: any = router.getInitialState(options);
  const withDeepStack = (st: any, tab: string) => ({ ...st, routes: st.routes.map((r: any) => (r.name === tab ? { ...r, state: { index: 1, routes: [{ name: 'Players' }, { name: 'PlayerDetail' }] } } : r)) });
  /* eslint-enable @typescript-eslint/no-explicit-any */
  s = router.getStateForAction(s, { type: 'JUMP_TO', payload: { name: 'PlayersTab' } } as never, options)!;
  s = withDeepStack(s, 'PlayersTab');
  s = router.getStateForAction(s, { type: 'JUMP_TO', payload: { name: 'TradesTab' } } as never, options)!;
  s = router.getStateForAction(s, { type: 'JUMP_TO', payload: { name: 'PlayersTab' } } as never, options)!;
  const players = s.routes.find((r: { name: string }) => r.name === 'PlayersTab') as { state?: { index: number; routes: unknown[] } };
  assert.equal(players.state?.index, 1, 'the open player is still open');
  assert.equal(players.state?.routes.length, 2);
});

test('footer tap plan: the open tab pops and scrolls, an opened tab switches, a new tab or another league navigates', () => {
  const base = { hasTabs: true, sameLeague: true, tabsFocused: true, focusedKey: 'players', key: 'players', mounted: true };
  assert.equal(planFooterTap(base), 'tab-press');
  assert.equal(planFooterTap({ ...base, key: 'waivers' }), 'switch');
  assert.equal(planFooterTap({ ...base, key: 'waivers', tabsFocused: false }), 'switch-from-above');
  assert.equal(planFooterTap({ ...base, key: 'waivers', mounted: false }), 'navigate');
  assert.equal(planFooterTap({ ...base, sameLeague: false }), 'navigate');
  assert.equal(planFooterTap({ ...base, hasTabs: false }), 'navigate');
  // The tab shown above another page is not "the open tab": tapping it closes the page rather than scrolling.
  assert.equal(planFooterTap({ ...base, tabsFocused: false }), 'switch-from-above');
});

test('menu pages open above the tabs and the footer is the same on them', () => {
  for (const name of ['News', 'More', 'Moves', 'Play', 'Home']) assert.ok((ROOT_ONLY_PAGES as readonly string[]).includes(name));
});

test('a tab stack never handles an action for another league (it bubbles up so the whole Tabs route is replaced)', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const base: any = StackRouter({ initialRouteName: 'Dashboard' });
  const router: any = { ...base, ...tabStackRouter(base, () => '1001') };
  const opts: any = { routeNames: ['Dashboard', 'PlayerDetail'], routeParamList: {}, routeGetIdList: {} };
  const state = base.getInitialState(opts);
  const other = router.getStateForAction(state, StackActions.popTo('Dashboard', { leagueId: '1002', leagueName: 'B' }), opts);
  assert.equal(other, null, 'another league is unhandled here');
  const same = router.getStateForAction(state, StackActions.popTo('Dashboard', { leagueId: '1001', leagueName: 'A' }), opts);
  assert.ok(same, 'the same league is still handled in the tab');
});

test('Android back: from a detail page, from a tab root, and from a menu page', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const names = ['TodayTab', 'TeamTab', 'PlayersTab'];
  const tabs: any = TabRouter({ backBehavior: 'history', initialRouteName: 'TodayTab' });
  const topts: any = { routeNames: names, routeParamList: {}, routeGetIdList: {} };
  // A tab's own stack: root + detail. Back pops the detail first.
  const stack: any = StackRouter({ initialRouteName: 'Players' });
  const sopts: any = { routeNames: ['Players', 'PlayerDetail'], routeParamList: {}, routeGetIdList: {} };
  let s = stack.getInitialState(sopts);
  s = stack.getStateForAction(s, StackActions.push('PlayerDetail', { id: 1 }), sopts);
  assert.equal(s.routes.length, 2);
  const popped = stack.getStateForAction(s, { type: 'GO_BACK' }, sopts);
  assert.equal(popped.routes.length, 1, 'back from a detail page pops it and stays in the tab');
  // At a tab's root, the stack has nothing to pop: it bubbles up to the tab navigator, which goes back through its HISTORY.
  assert.equal(stack.getStateForAction(popped, { type: 'GO_BACK' }, sopts), null, 'a tab root has nothing to pop');
  let t = tabs.getInitialState(topts);
  t = tabs.getStateForAction(t, { type: 'JUMP_TO', payload: { name: 'PlayersTab' } }, topts);
  t = tabs.getStateForAction(t, { type: 'JUMP_TO', payload: { name: 'TeamTab' } }, topts);
  const back1 = tabs.getStateForAction(t, { type: 'GO_BACK' }, topts);
  assert.equal(back1.routes[back1.index].name, 'PlayersTab', 'back from a tab root goes to the tab you came from');
  const back2 = tabs.getStateForAction(back1, { type: 'GO_BACK' }, topts);
  assert.equal(back2.routes[back2.index].name, 'TodayTab');
  assert.equal(tabs.getStateForAction(back2, { type: 'GO_BACK' }, topts), null, 'back from the first tab leaves the tabs (root stack decides)');
  // A menu page sits above Tabs on the root stack: back returns to the Tabs route with its state untouched.
  const root: any = StackRouter({ initialRouteName: 'Home' });
  const ropts: any = { routeNames: ['Home', 'Tabs', 'Settings'], routeParamList: {}, routeGetIdList: {} };
  let r = root.getInitialState(ropts);
  r = root.getStateForAction(r, StackActions.push('Tabs', { lg: '1001' }), ropts);
  const tabsKey = r.routes[1].key;
  r = root.getStateForAction(r, StackActions.push('Settings'), ropts);
  const fromMenu = root.getStateForAction(r, { type: 'GO_BACK' }, ropts);
  assert.equal(fromMenu.routes.at(-1).key, tabsKey, 'back from a menu page returns to the same Tabs route');
});

test('league switch from EVERY tab, through nested navigators (stack, then tabs, then root): no tab can keep the old league', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const root = rootRouter();
  // The Tabs route as it stands after the app has opened every tab for league 1001.
  const stackOf = (rootName: string) => {
    const s: any = StackRouter({ initialRouteName: rootName });
    const o: any = { routeNames: [rootName, 'PlayerDetail', 'PlayerCompare'], routeParamList: {}, routeGetIdList: {} };
    const router: any = { ...s, ...tabStackRouter(s, () => '1001') };
    return { router, o, state: s.getInitialState(o) };
  };
  for (const tab of TAB_ROOTS) {
    const inner = stackOf(tab.route);
    inner.state.routes[0].params = { ...L1 };
    const action = StackActions.popTo(tab.route, { ...L2 });
    // 1. The tab's own stack is asked first and must decline.
    assert.equal(inner.router.getStateForAction(inner.state, action, inner.o), null, `${tab.route}: the tab stack declines another league`);
    // 2. (The tab navigator has no route of that name and declines too.) The root router then handles it.
    const start = root.router.getStateForAction(root.initial, { type: 'NAVIGATE', payload: { name: tab.route, params: { ...L1 } } }, root.options);
    const tabsKey = start.routes.find((r: any) => r.name === 'Tabs').key;
    const next = root.router.getStateForAction(start, action, root.options);
    const tabs = next.routes.find((r: any) => r.name === 'Tabs');
    assert.notEqual(tabs.key, tabsKey, `${tab.route}: the Tabs route is replaced, not edited`);
    assert.equal(tabs.params.lg, '1002');
    assert.equal(tabs.state, undefined, `${tab.route}: no nested tab state survives the switch`);
    assert.equal(next.routes.filter((r: any) => r.name === 'Tabs').length, 1, 'one Tabs route only (back never returns to the old league)');
  }
});

test('All leagues parks the tabs; the same league gets them back (same key and state), another league gets fresh ones', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  clearParkedTabs();
  const { router, options, initial } = rootRouter();
  let s = router.getStateForAction(initial, { type: 'NAVIGATE', payload: { name: 'Players', params: { ...L1 } } }, options);
  const tabs = s.routes.find((r: any) => r.name === 'Tabs');
  // The mounted navigator writes its state into the route; do the same here.
  s = { ...s, routes: s.routes.map((r: any) => (r === tabs ? { ...r, state: { index: 2, routes: [{ name: 'PlayersTab', key: 'pt', state: { index: 1, routes: [{ name: 'Players' }, { name: 'PlayerDetail' }] } }] } } : r)) };
  const home = router.getStateForAction(s, StackActions.popTo('Home'), options);
  assert.ok(!home.routes.some((r: any) => r.name === 'Tabs'), 'All leagues leaves Home alone');
  const again = router.getStateForAction(home, { type: 'NAVIGATE', payload: { name: 'Players', params: { ...L1 } } }, options);
  const back = again.routes.find((r: any) => r.name === 'Tabs');
  assert.equal(back.key, tabs.key, 'the same league brings the same Tabs route back');
  assert.equal(back.state.routes[0].state.routes.length, 2, 'with the page you left (player detail) still open');
  // Another league: nothing comes back.
  const home2 = router.getStateForAction(again, StackActions.popTo('Home'), options);
  const other = router.getStateForAction(home2, { type: 'NAVIGATE', payload: { name: 'Players', params: { ...L2 } } }, options);
  const fresh = other.routes.find((r: any) => r.name === 'Tabs');
  assert.notEqual(fresh.key, tabs.key);
  assert.equal(fresh.state, undefined);
  clearParkedTabs();
});

test('parked tabs expire, are one slot only, and sign-out (clearParkedTabs) drops them', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const park = (router: any, options: any, initial: any, lg: any) => {
    let s = router.getStateForAction(initial, { type: 'NAVIGATE', payload: { name: 'Players', params: { ...lg } } }, options);
    s = { ...s, routes: s.routes.map((r: any) => (r.name === 'Tabs' ? { ...r, state: { index: 0, routes: [{ name: 'PlayersTab' }] } } : r)) };
    return { s, home: router.getStateForAction(s, StackActions.popTo('Home'), options) };
  };
  const { router, options, initial } = rootRouter();
  const realNow = Date.now;
  try {
    // Expired
    clearParkedTabs();
    let { s, home } = park(router, options, initial, L1);
    const key = s.routes.find((r: any) => r.name === 'Tabs').key;
    Date.now = () => realNow() + PARKED_TTL_MS + 1000;
    let again = router.getStateForAction(home, { type: 'NAVIGATE', payload: { name: 'Players', params: { ...L1 } } }, options);
    assert.notEqual(again.routes.find((r: any) => r.name === 'Tabs').key, key, 'an old parked route is not brought back');
    Date.now = realNow;
    // Sign-out
    ({ s, home } = park(router, options, initial, L1));
    const key2 = s.routes.find((r: any) => r.name === 'Tabs').key;
    clearParkedTabs();
    again = router.getStateForAction(home, { type: 'NAVIGATE', payload: { name: 'Players', params: { ...L1 } } }, options);
    assert.notEqual(again.routes.find((r: any) => r.name === 'Tabs').key, key2, 'sign-out clears the parked tabs');
    // One slot: parking a second league replaces the first
    ({ s, home } = park(router, options, initial, L1));
    const second = park(router, options, initial, L2);
    const back1 = router.getStateForAction(second.home, { type: 'NAVIGATE', payload: { name: 'Players', params: { ...L1 } } }, options);
    assert.equal(back1.routes.find((r: any) => r.name === 'Tabs').state, undefined, 'only the latest league is parked');
  } finally {
    Date.now = realNow;
    clearParkedTabs();
  }
});

test('random operations at router level: 5 seeds x 200 ops, every tab carries the new league after every switch', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const leagues: Record<string, string> = { '1001': 'Sunday Regulars', '1002': 'Work League', '1003': 'Dynasty Bros' };
  const ids = Object.keys(leagues);
  for (const seed0 of [11, 222, 3333, 44444, 555555]) {
    let seed = seed0;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
    clearParkedTabs();
    const root = rootRouter();
    let rootState: any = root.initial;
    let lg = '1001';
    let focused = 'today';
    // The mounted tab stacks, keyed by the Tabs route key they belong to (a new Tabs key mounts fresh, empty ones).
    let stacks = new Map<string, any>();
    const tabsRoute = () => rootState.routes.find((r: any) => r.name === 'Tabs');
    const stackFor = (tab: (typeof TAB_ROOTS)[number]) => {
      let st = stacks.get(tab.key);
      if (!st) {
        const base: any = StackRouter({ initialRouteName: tab.route });
        const opts: any = { routeNames: [tab.route, 'PlayerDetail', 'PlayerCompare'], routeParamList: {}, routeGetIdList: {} };
        const st0 = base.getInitialState(opts);
        st0.routes[0].params = { leagueId: lg, leagueName: leagues[lg] };
        st = { base, opts, state: st0, router: { ...base, ...tabStackRouter(base, () => tabsRoute()?.params?.lg ?? null) } };
        stacks.set(tab.key, st);
      }
      return st;
    };
    const dispatch = (action: any) => {
      // Like React Navigation: the focused tab's stack first, then (unhandled) the root.
      const tab = TAB_ROOTS.find((t) => t.key === focused)!;
      if (tabsRoute()) {
        const st = stackFor(tab);
        const handled = st.router.getStateForAction(st.state, action, st.opts);
        if (handled) {
          st.state = handled;
          return;
        }
      }
      const before = tabsRoute()?.key;
      const next = root.router.getStateForAction(rootState, action, root.options);
      if (!next) return;
      rootState = next;
      if (tabsRoute()?.key !== before) stacks = new Map();
    };
    const everyTabIs = (want: string, ctx: string) => {
      assert.equal(tabsRoute()?.params?.lg, want, `${ctx}: Tabs route league`);
      for (const [k, st] of stacks) for (const r of st.state.routes) {
        const l = r.params?.leagueId;
        assert.ok(l === undefined || l === want, `${ctx}: tab ${k} page ${r.name} shows ${l}, wanted ${want}`);
      }
    };
    // Open the tabs for league 1001.
    dispatch({ type: 'NAVIGATE', payload: { name: 'Dashboard', params: { leagueId: lg, leagueName: leagues[lg] } } });
    for (let i = 0; i < 200; i++) {
      const r = rnd();
      if (r < 0.4) {
        focused = pick(TAB_ROOTS).key;
        const t = TAB_ROOTS.find((x) => x.key === focused)!;
        if (tabsRoute()) stackFor(t);
      } else if (r < 0.55) {
        if (tabsRoute()) dispatch(StackActions.push(pick(['PlayerDetail', 'PlayerCompare']), { leagueId: lg, leagueName: leagues[lg] }));
      } else if (r < 0.7) {
        if (tabsRoute()) dispatch({ type: 'GO_BACK' });
      } else if (r < 0.9) {
        if (!tabsRoute()) continue;
        // League switch from the focused tab: every tab, mounted or not, must carry the new league.
        const to = pick(ids.filter((x) => x !== lg));
        const tab = TAB_ROOTS.find((t) => t.key === focused)!;
        dispatch(StackActions.popTo(tab.route, { leagueId: to, leagueName: leagues[to] }));
        lg = to;
        everyTabIs(lg, `seed ${seed0} op ${i} switch`);
        for (const t of TAB_ROOTS) {
          focused = t.key;
          stackFor(t);
          dispatch(StackActions.popTo(t.route, { leagueId: lg, leagueName: leagues[lg] }));
          everyTabIs(lg, `seed ${seed0} op ${i} visit ${t.key}`);
        }
      } else {
        // All leagues, then back into the same or another league.
        dispatch(StackActions.popTo('Home'));
        const to = rnd() < 0.5 ? lg : pick(ids);
        const hadParked = to === lg;
        dispatch({ type: 'NAVIGATE', payload: { name: 'Players', params: { leagueId: to, leagueName: leagues[to] } } });
        if (!hadParked) stacks = new Map();
        lg = to;
        focused = 'players';
        everyTabIs(lg, `seed ${seed0} op ${i} reopen`);
      }
    }
  }
  clearParkedTabs();
});

// ---- League is a kept-alive tab like the others ------------------------------------------------------------------------

test('League is a tab: Teams is its root, not a page above the tabs, and the bar item routes through the tab host', () => {
  const league = TAB_ROOTS.find((t) => t.key === 'league');
  assert.deepEqual(league, { key: 'league', tab: 'LeagueTab', route: 'Teams' });
  assert.ok(!(TAB_STACK_PAGES as readonly string[]).includes('Teams'), 'Teams is no longer a league page');
  assert.ok(!ROOT_STACK_ROUTES.includes('Teams'), 'and is not registered in the root stack');
  assert.equal(tabForRoute('Teams')?.tab, 'LeagueTab');
  assert.equal(tabStackRoutes('Teams')[0], 'Teams');
  // Players, Waivers and Matchup stay kept-alive tabs even though the bar does not list them.
  for (const key of ['players', 'waivers', 'matchup']) assert.ok(TAB_ROOTS.some((t) => t.key === key), `${key} is still a tab`);
  const footer = read('../components/AppFooter.tsx');
  assert.doesNotMatch(footer, /popTo\(target\.name/, 'the footer sends League through goToFooterTab like every other tab');
});

test('every way into Teams (navigate, popTo, replace: links, pushes, redirects) lands on the League tab of the Tabs host', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const { router, options, initial } = rootRouter();
  for (const type of ['NAVIGATE', 'POP_TO', 'REPLACE'] as const) {
    const payload = { name: 'Teams', params: { ...L1, initialTab: 'playoff' } };
    const action = type === 'REPLACE' ? { type, payload, source: initial.routes[0].key } : { type, payload };
    const next = router.getStateForAction(initial, action as never, options)!;
    const top = next.routes[next.index];
    assert.equal(top.name, TABS_ROUTE, type);
    const p = top.params as any;
    assert.equal(p.screen, 'LeagueTab', type);
    assert.equal(p.params.screen, 'Teams', type);
    assert.equal(p.params.params.initialTab, 'playoff', `${type} keeps the page's own params`);
  }
  // From a page above the tabs, Back still goes to where it came from: the Tabs route is pushed on top of the stack that was there.
  let s = router.getStateForAction(initial, { type: 'NAVIGATE', payload: { name: 'More', params: L1 } } as never, options)!;
  s = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: 'Teams', params: L1 } } as never, options)!;
  assert.equal(s.routes[s.index].name, TABS_ROUTE);
  const back = router.getStateForAction(s, { type: 'GO_BACK' } as never, options)!;
  assert.equal(back.routes[back.index].name, 'More', 'Back from League returns to the page it was opened from');
  /* eslint-enable @typescript-eslint/no-explicit-any */
});

test('League keeps its state when you leave and return, and a league switch resets it', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const tabs: any = TabRouter({ initialRouteName: 'TodayTab', backBehavior: 'history' });
  const topts: any = { routeNames: TAB_ROOTS.map((t) => t.tab), routeParamList: {}, routeGetIdList: {} };
  let t: any = tabs.getInitialState(topts);
  t = tabs.getStateForAction(t, { type: 'JUMP_TO', payload: { name: 'LeagueTab' } }, topts);
  t = { ...t, routes: t.routes.map((r: any) => (r.name === 'LeagueTab' ? { ...r, state: { index: 1, routes: [{ name: 'Teams' }, { name: 'TeamRoster' }] } } : r)) };
  t = tabs.getStateForAction(t, { type: 'JUMP_TO', payload: { name: 'TeamTab' } }, topts);
  t = tabs.getStateForAction(t, { type: 'JUMP_TO', payload: { name: 'LeagueTab' } }, topts);
  const lg = t.routes.find((r: any) => r.name === 'LeagueTab');
  assert.equal(lg.state.index, 1, 'the opened team is still open');
  assert.equal(lg.state.routes.length, 2);
  const back = tabs.getStateForAction(t, { type: 'GO_BACK' }, topts);
  assert.equal(back.routes[back.index].name, 'TeamTab', 'Back from the League tab goes to the tab you came from');

  // Same league: the Tabs route (and League's stack) is kept. Another league: a fresh Tabs route with none of it.
  const { router, options, initial } = rootRouter();
  let s = router.getStateForAction(initial, { type: 'NAVIGATE', payload: { name: 'Teams', params: L1 } } as never, options)!;
  const first = s.routes[s.index];
  s = { ...s, routes: s.routes.map((r: any) => (r === first ? { ...r, state: { index: 0, routes: [{ name: 'LeagueTab', state: { index: 1, routes: [{ name: 'Teams' }, { name: 'TeamRoster' }] } }] } } : r)) };
  const same = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: 'Trades', params: L1 } } as never, options)!;
  assert.equal(same.routes[same.index].key, first.key);
  const leagueState = (same.routes[same.index].state as any).routes.find((r: any) => r.name === 'LeagueTab').state;
  assert.equal(leagueState.index, 1, 'League keeps its place while another tab opens');
  const other = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: 'Teams', params: L2 } } as never, options)!;
  assert.notEqual(other.routes[other.index].key, first.key, 'another league resets every tab, League included');
  assert.equal(other.routes[other.index].state, undefined);
  /* eslint-enable @typescript-eslint/no-explicit-any */
});

test('footer taps: Team from Players/Waivers switches (scroll kept), Team on Team scrolls to top, League is a normal tab', () => {
  const base = { hasTabs: true, sameLeague: true, tabsFocused: true, mounted: true };
  for (const onTab of ['players', 'waivers']) assert.equal(planFooterTap({ ...base, focusedKey: onTab, key: 'team' }), 'switch', `Team from ${onTab} goes to the Team tab`);
  assert.equal(planFooterTap({ ...base, focusedKey: 'team', key: 'team' }), 'tab-press', 'Team again scrolls to top');
  assert.equal(planFooterTap({ ...base, focusedKey: 'today', key: 'league' }), 'switch');
  assert.equal(planFooterTap({ ...base, focusedKey: 'league', key: 'league' }), 'tab-press');
  assert.equal(planFooterTap({ ...base, focusedKey: 'today', key: 'league', mounted: false }), 'navigate');
  assert.equal(planFooterTap({ ...base, focusedKey: 'today', key: 'league', sameLeague: false }), 'navigate', 'another league rebuilds the tabs');
});

// ---- Matchup is a kept-alive tab like Players and Waivers --------------------------------------------------------------

test('Matchup is a tab: its own root, not a page above the tabs, and every way into it lands on the Matchup tab with its params', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  assert.deepEqual(TAB_ROOTS.find((t) => t.key === 'matchup'), { key: 'matchup', tab: 'MatchupTab', route: 'Matchup' });
  assert.ok(!(TAB_STACK_PAGES as readonly string[]).includes('Matchup'), 'Matchup is no longer a league page');
  assert.ok(!ROOT_STACK_ROUTES.includes('Matchup'), 'and is not registered in the root stack');
  assert.equal(tabStackRoutes('Matchup')[0], 'Matchup');
  assert.ok(ALL_ROUTES.includes('Matchup'));
  const { router, options, initial } = rootRouter();
  const plan = { ...L1, plan: 'swap', out: 'a1', in: 'b2' };
  for (const type of ['NAVIGATE', 'PUSH', 'POP_TO', 'REPLACE'] as const) {
    const next = router.getStateForAction(initial, { type, payload: { name: 'Matchup', params: plan } } as never, options)!;
    const top = next.routes[next.index];
    assert.equal(top.name, TABS_ROUTE, type);
    const p = top.params as any;
    assert.equal(p.screen, 'MatchupTab', type);
    assert.equal(p.params.screen, 'Matchup', type);
    assert.deepEqual(p.params.params, plan, `${type} hands plan / out / in to the page`);
    assert.equal(p.lg, L1.leagueId);
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */
});

test('Matchup opened again with other params keeps the same Tabs route (its place is kept), another league replaces it', () => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const { router, options, initial } = rootRouter();
  let s = router.getStateForAction(initial, { type: 'NAVIGATE', payload: { name: 'Matchup', params: L1 } } as never, options)!;
  const first = s.routes[s.index];
  const again = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: 'Matchup', params: { ...L1, plan: 'all' } } } as never, options)!;
  assert.equal(again.routes[again.index].key, first.key, 'same league: the Tabs route (and the mounted Matchup) is kept');
  assert.equal((again.routes[again.index].params as any).params.params.plan, 'all', 'the new params reach the mounted page');
  const other = router.getStateForAction(s, { type: 'NAVIGATE', payload: { name: 'Matchup', params: L2 } } as never, options)!;
  assert.notEqual(other.routes[other.index].key, first.key, 'another league rebuilds every tab: the old matchup cannot stay on screen');
  assert.equal(other.routes[other.index].state, undefined);
  // The Matchup tab's own stack declines another league so the root router can rebuild the tabs.
  const base: any = StackRouter({ initialRouteName: 'Matchup' });
  const o: any = { routeNames: ['Matchup', 'PlayerDetail'], routeParamList: {}, routeGetIdList: {} };
  const inner: any = { ...base, ...tabStackRouter(base, () => L1.leagueId) };
  assert.equal(inner.getStateForAction(base.getInitialState(o), StackActions.popTo('Matchup', L2), o), null);
  s = again;
  /* eslint-enable @typescript-eslint/no-explicit-any */
});

test('MatchupScreen: a hidden tab does not poll, applies new plan params while mounted, and scrolls to top on a repeat tab tap', () => {
  const src = read('../screens/MatchupScreen.tsx');
  assert.match(src, /refetchInterval:[\s\S]{0,160}isFocused/, 'live polling only while focused');
  assert.match(src, /if \(!isFocused\) return undefined;[\s\S]{0,400}setInterval/, 'the clock and the foreground refetch run only while focused');
  assert.match(src, /useScrollToTop\(scrollRef\)/);
  assert.doesNotMatch(src, /autoPlanned/, 'the plan request is no longer applied once per screen lifetime');
  assert.match(src, /handledParams\.current === routeParams/);
});
