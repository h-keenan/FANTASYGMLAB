import { CommonActions, createNavigationContainerRef } from '@react-navigation/native';
import { StackActions } from '@react-navigation/routers';

import { setLastLeague } from '../lib/lastLeague';
import { leagueSwitchDestination, type LeagueTarget } from '../lib/leagueSwitch';

import type { RootStackParamList } from './RootNavigator';
import { TABS_ROUTE, TAB_STACK_PAGES, tabForKey, tabForRoute } from './routeTable';
import { focusedTabKey, tabsAreFocused } from './tabsHandle';

/**
 * A ref-based handle onto the navigator so components rendered outside the
 * screen tree (the GM Orb floating menu) can navigate and read the current
 * route's params without every screen threading navigation/league context
 * down manually.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

export function currentLeagueContext(): { leagueId: string; leagueName: string } | null {
  if (!navigationRef.isReady()) return null;
  const route = navigationRef.getCurrentRoute();
  const params = route?.params as { leagueId?: string; leagueName?: string } | undefined;
  if (params?.leagueId && params?.leagueName) {
    return { leagueId: params.leagueId, leagueName: params.leagueName };
  }
  return null;
}

/**
 * Open a page inside the tab that is open right now, so it joins that tab's own history (Back returns to the tab's page,
 * the footer stays). Used by callers outside the screen tree (the player quick view, push taps). Pages that are not
 * league pages, or no open tabs, fall back to a plain `navigate`, which the root router resolves.
 */
export function navigateInOpenTab(name: string, params?: object): void {
  if (!navigationRef.isReady()) return;
  const target = openTabStackKey();
  if (target && (TAB_STACK_PAGES as readonly string[]).includes(name)) {
    navigationRef.dispatch({ ...CommonActions.navigate({ name, params: params as object | undefined }), target });
    return;
  }
   
  (navigationRef.navigate as any)(name, params);
}

/** The key of the open tab's stack navigator, when the tabs are the top of the root stack. */
function openTabStackKey(): string | undefined {
  if (!tabsAreFocused()) return undefined;
  const root = navigationRef.getRootState() as { routes: { name: string; state?: { index?: number; routes?: { state?: { key?: string } }[] } }[] } | undefined;
  const tabs = root?.routes.find((r) => r.name === TABS_ROUTE)?.state;
  return tabs?.routes?.[tabs.index ?? 0]?.state?.key;
}

/**
 * Switch to another saved league, staying on the current screen when it's league-scoped (tap-depth audit #5, mirrors
 * web's swapLeagueIdInPath). Switching rebuilds the tabs for the new league (navigation/tabsRouter.ts replaces the Tabs
 * route), so no tab can keep showing the previous league. A tab's root page is opened directly; a league page opened
 * from a tab is rebuilt on top of that tab's root, so Back still works. Anything else is replaced in place. Shared by
 * the header league switcher and the GM orb's inline list.
 */
export function switchLeagueKeepingScreen(target: LeagueTarget, currentLeagueId: string | null | undefined): void {
  if (!navigationRef.isReady()) return;
  // The league the app opens to next time, and the one the footer names when no page shows a league.
  void setLastLeague(target);
  const current = navigationRef.getCurrentRoute();
  const destination = leagueSwitchDestination(current, currentLeagueId, target);
  if (tabForRoute(destination.name)) {
    navigationRef.dispatch(StackActions.popTo(destination.name, destination.params));
    return;
  }
  const openTab = tabsAreFocused() ? tabForKey(focusedTabKey()) : null;
  if (openTab && (TAB_STACK_PAGES as readonly string[]).includes(destination.name)) {
    const rootParams = { leagueId: target.leagueId, leagueName: target.leagueName };
    navigationRef.dispatch(
      CommonActions.navigate({
        name: TABS_ROUTE,
        params: { lg: target.leagueId, ln: target.leagueName, screen: openTab.tab, params: { state: { index: 1, routes: [{ name: openTab.route, params: rootParams }, { name: destination.name, params: destination.params }] } } },
      }),
    );
    return;
  }
  if (current && destination.name === current.name) {
    navigationRef.dispatch(StackActions.replace(destination.name, destination.params));
  } else {
    navigationRef.dispatch(StackActions.popTo(destination.name, destination.params));
  }
}
