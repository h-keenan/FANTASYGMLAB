/**
 * Routing for the Tabs host, as a router override on the root stack (no React Native imports: node-testable).
 *
 * Screens and services still navigate by page name (`navigate('Players', ...)`, `popTo('Trades', ...)`, push taps, deep
 * links). Those names are no longer registered in the root stack: they are the roots of the tabs' own stacks. An
 * action that names one of them reaches the root router (it bubbles up from wherever it started) and is rewritten
 * here into "go to Tabs, show that tab, show that page as its root, with these params". The old calls keep working
 * unchanged.
 *
 * League safety: the Tabs route remembers which league its tabs show (`lg`). An action for a DIFFERENT league replaces
 * the Tabs route with a fresh one (new key), so every tab remounts empty and can never show the previous league's data.
 */
import type { NavigationAction, NavigationState, ParamListBase, PartialState, Router, RouterConfigOptions } from '@react-navigation/routers';

import { TABS_ROUTE, tabForRoute } from './routeTable.ts';

type AnyState = NavigationState<ParamListBase> | PartialState<NavigationState<ParamListBase>>;
type AnyRoute = { key?: string; name: string; params?: object | undefined; state?: AnyState };

/** The page name and params an action asks for, when it asks for one of the tab roots; else null. */
export function tabRootRequest(action: NavigationAction): { name: string; params: Record<string, unknown> | undefined } | null {
  if (action.type !== 'NAVIGATE' && action.type !== 'PUSH' && action.type !== 'POP_TO' && action.type !== 'REPLACE') return null;
  const payload = (action.payload ?? {}) as { name?: string; params?: Record<string, unknown> };
  if (!payload.name || !tabForRoute(payload.name)) return null;
  return { name: payload.name, params: payload.params };
}

function leagueIdOf(params: Record<string, unknown> | undefined): string | undefined {
  const id = params?.leagueId;
  return typeof id === 'string' && id ? id : undefined;
}

/** The params the Tabs route gets to show `name` as its tab's root. `lg` is the league the tabs belong to. */
export function tabsRouteParams(name: string, params: Record<string, unknown> | undefined): Record<string, unknown> {
  const tab = tabForRoute(name);
  const out: Record<string, unknown> = { screen: tab?.tab, params: { screen: name, params, pop: true } };
  const lg = leagueIdOf(params);
  if (lg) {
    out.lg = lg;
    // The league's name travels with its id, so the footer can name the league the tabs show without a second source of truth.
    if (typeof params?.leagueName === 'string') out.ln = params.leagueName;
  }
  return out;
}

let keyCounter = 0;

/** A copy of `state` without the route with this key, anywhere in the tree. Null when it is not there or is the only route of its stack. */
export function removeRouteDeep<S extends AnyState>(state: S, key: string): S | null {
  const routes = (state.routes ?? []) as AnyRoute[];
  const at = routes.findIndex((r) => r.key === key);
  if (at >= 0) {
    if (routes.length < 2) return null;
    const nextRoutes = routes.filter((_, i) => i !== at);
    const index = Math.min(Math.max(0, (state.index ?? routes.length - 1) - (at <= (state.index ?? routes.length - 1) ? 1 : 0)), nextRoutes.length - 1);
    return { ...state, routes: nextRoutes, index } as S;
  }
  for (let i = 0; i < routes.length; i += 1) {
    const child = routes[i].state;
    if (!child) continue;
    const next = removeRouteDeep(child, key);
    if (next) {
      const nextRoutes = routes.map((r, j) => (j === i ? { ...r, state: next } : r));
      return { ...state, routes: nextRoutes } as S;
    }
  }
  return null;
}

/** The Tabs params an action asks for, either by naming a tab root page or by navigating to Tabs with a league (`lg`). */
function tabsParamsFor(action: NavigationAction): Record<string, unknown> | null {
  const request = tabRootRequest(action);
  if (request) return tabsRouteParams(request.name, request.params);
  if (action.type === 'NAVIGATE') {
    const payload = (action.payload ?? {}) as { name?: string; params?: Record<string, unknown> };
    if (payload.name === TABS_ROUTE && typeof payload.params?.lg === 'string') return payload.params;
  }
  return null;
}

/**
 * "All leagues" (pop to Home) removes the Tabs route. Its state (each tab's history, sub-tab and params) is parked here, and put back
 * when the SAME league is opened again, so you land on the page you left (its data is still cached and reloads in the background).
 * Another league, or sign-out (`clearParkedTabs`), drops it: nothing from one league can ever come back under another.
 */
/** Parked tabs older than this are dropped (their pages would be stale). One slot only: memory is one route's state, never a pile. */
export const PARKED_TTL_MS = 30 * 60 * 1000;
let parked: { lg: string; route: unknown; at: number } | null = null;
export function clearParkedTabs(): void {
  parked = null;
}

/** Drops the parked tabs when they are this league's (it was archived or removed: it must not come back from the park). */
export function clearParkedTabsFor(leagueId: string): void {
  if (parked?.lg === leagueId) parked = null;
}

/** Router override for the root stack. Pass to `<Stack.Navigator UNSTABLE_router={rootTabsRouter}>`. */
export function rootTabsRouter<R extends Router<NavigationState<ParamListBase>, NavigationAction>>(original: R): Partial<R> {
  return {
    getStateForAction(state: NavigationState<ParamListBase>, action: NavigationAction, options: RouterConfigOptions) {
      const params = tabsParamsFor(action);
      if (!params) {
        const result = original.getStateForAction(state, action, options);
        // The Tabs route was popped away (All leagues): park it for the same league's return.
        const had = state.routes.find((r) => r.name === TABS_ROUTE);
        if (had && result && !result.routes.some((r) => r.name === TABS_ROUTE)) {
          const lg = (had.params as { lg?: unknown } | undefined)?.lg;
          parked = typeof lg === 'string' && had.state ? { lg, route: had, at: Date.now() } : null;
        }
        return result;
      }

      let base = state;
      // A redirect page (replace('Dashboard') from a retired route) must not stay behind in its stack.
      if (action.type === 'REPLACE' && action.source) {
        const removed = removeRouteDeep(state, action.source);
        if (removed) base = removed;
      }

      let tabsRoute = base.routes.find((r) => r.name === TABS_ROUTE);
      if (!tabsRoute && parked) {
        const back = parked;
        parked = null;
        if (back.lg === (params.lg as string | undefined) && Date.now() - back.at < PARKED_TTL_MS) {
          // Same league again: the parked route (own key, own tab state) comes back instead of a blank one.
          base = { ...base, routes: [...base.routes, back.route as (typeof base.routes)[number]], index: base.routes.length };
          tabsRoute = back.route as (typeof base.routes)[number];
        }
      }
      const wanted = params.lg as string | undefined;
      const had = (tabsRoute?.params as { lg?: string } | undefined)?.lg;
      if (tabsRoute && wanted && had && wanted !== had) {
        keyCounter += 1;
        base = { ...base, routes: base.routes.map((r) => (r === tabsRoute ? { ...r, key: `${TABS_ROUTE}-${wanted}-${keyCounter}`, state: undefined, params: undefined } : r)) };
      }

      const next = original.getStateForAction(base, { type: 'NAVIGATE', payload: { name: TABS_ROUTE, params, pop: true } } as NavigationAction, options);
      return next ?? null;
    },
  } as Partial<R>;
}

const LEAGUE_ACTIONS = new Set(['NAVIGATE', 'PUSH', 'POP_TO', 'REPLACE']);

/**
 * Router override for each tab's own stack. An action aimed at ANOTHER league than the one the tabs show must not be handled inside one
 * tab's stack (that would give a single tab the new league's params while the other four keep the old league's pages). It returns null
 * (unhandled), so the action bubbles up to the root stack, where `rootTabsRouter` replaces the whole Tabs route for the new league.
 * `shownLeague` reads the league the Tabs route shows now (tabsHandle.tabsLeagueId).
 */
export function tabStackRouter<R extends Router<NavigationState<ParamListBase>, NavigationAction>>(
  original: R,
  shownLeague: () => string | null,
): Partial<R> {
  return {
    getStateForAction(state: NavigationState<ParamListBase>, action: NavigationAction, options: RouterConfigOptions) {
      if (LEAGUE_ACTIONS.has(action.type)) {
        const payload = (action.payload ?? {}) as { params?: { leagueId?: unknown } };
        const wanted = payload.params?.leagueId;
        const shown = shownLeague();
        if (typeof wanted === 'string' && shown && wanted !== shown) return null;
      }
      return original.getStateForAction(state, action, options);
    },
  } as Partial<R>;
}
