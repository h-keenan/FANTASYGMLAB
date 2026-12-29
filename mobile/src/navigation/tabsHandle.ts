import type { NavigationHelpers, ParamListBase } from '@react-navigation/native';

import { TABS_ROUTE, tabForTabName } from './routeTable';
import { navigationRef } from './navigationRef';

/**
 * A handle on the mounted Tabs host, for the footer (it lives outside the navigator, at the root). Set by TabsNavigator while
 * it is mounted. Everything here reads navigation state; nothing keeps its own copy of "which tab is open".
 */
let tabsNavigation: NavigationHelpers<ParamListBase> | null = null;

export function setTabsNavigation(navigation: NavigationHelpers<ParamListBase> | null): void {
  tabsNavigation = navigation;
}

export function getTabsNavigation(): NavigationHelpers<ParamListBase> | null {
  return tabsNavigation;
}

type RouteLike = { key: string; name: string; params?: object; state?: { routes?: RouteLike[]; index?: number } };

/** The Tabs route in the root stack, when there is one. */
function tabsRoute(): RouteLike | null {
  if (!navigationRef.isReady()) return null;
  const root = navigationRef.getRootState() as { routes: RouteLike[] } | undefined;
  return root?.routes.find((r) => r.name === TABS_ROUTE) ?? null;
}

/** The league the Tabs host was opened for (the `lg` route param), else null. */
export function tabsLeagueId(): string | null {
  const lg = (tabsRoute()?.params as { lg?: unknown } | undefined)?.lg;
  return typeof lg === 'string' ? lg : null;
}

/** The league the Tabs host shows (id and name), else null. The footer's league while the tabs are open: it can never name another league than the pages do. */
export function tabsLeague(): { leagueId: string; leagueName: string } | null {
  const p = tabsRoute()?.params as { lg?: unknown; ln?: unknown } | undefined;
  return typeof p?.lg === 'string' && typeof p?.ln === 'string' ? { leagueId: p.lg, leagueName: p.ln } : null;
}

/** True while the top of the root stack is the Tabs host (no page open above the tabs). */
export function tabsAreFocused(): boolean {
  if (!navigationRef.isReady()) return false;
  const root = navigationRef.getRootState() as { routes: RouteLike[]; index: number } | undefined;
  return root?.routes[root.index]?.name === TABS_ROUTE;
}

/** The footer key ('today' | 'team' | ...) of the open tab; null when the tabs are not open. */
export function focusedTabKey(): string | null {
  const route = tabsRoute();
  const state = route?.state;
  if (!state?.routes) return null;
  const tabName = state.routes[state.index ?? 0]?.name;
  return tabForTabName(tabName)?.key ?? null;
}

/** Whether this tab already has a stack (it was opened before), so switching to it keeps its history and scroll. */
export function tabIsMounted(tabName: string): boolean {
  const state = tabsRoute()?.state;
  return Boolean(state?.routes?.find((r) => r.name === tabName)?.state);
}

/** The route key of a tab inside the tab navigator (what `tabPress` events target). */
export function tabRouteKey(tabName: string): string | null {
  return tabsRoute()?.state?.routes?.find((r) => r.name === tabName)?.key ?? null;
}
