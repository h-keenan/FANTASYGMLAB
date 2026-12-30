import { StackActions } from '@react-navigation/routers';

import { footerTabTarget } from '../lib/appFooter';
import { navigationRef } from './navigationRef';
import { planFooterTap } from './footerTapPlan';
import { tabForKey } from './routeTable';
import { focusedTabKey, getTabsNavigation, tabIsMounted, tabRouteKey, tabsAreFocused, tabsLeagueId } from './tabsHandle';

/**
 * What a footer tap does, given the tab it names and where that tab goes (`footerTabTarget`).
 *
 * - The open tab again: a `tabPress`, which pops that tab's stack to its root (the stack listens for it) and then scrolls
 *   the root page to the top (useScrollToTop on the tab roots). Nothing is rebuilt.
 * - A tab that was opened before: just switch to it. Its history, scroll position and sub-tab are exactly as left.
 *   Pages open above the tabs (the menu's pages) are closed first.
 * - A tab not opened yet, or the tabs showing another league: navigate to the page by name; the root router builds
 *   (or rebuilds, for another league) the Tabs host with that page as the tab's root.
 */
export function goToFooterTab(key: string, target: NonNullable<ReturnType<typeof footerTabTarget>>): void {
  const tab = tabForKey(key);
  if (!tab) return;
  const leagueId = (target.params as { leagueId?: string } | undefined)?.leagueId;
  const tabs = getTabsNavigation();
  const plan = planFooterTap({
    hasTabs: Boolean(tabs),
    sameLeague: !leagueId || tabsLeagueId() === leagueId,
    tabsFocused: tabsAreFocused(),
    focusedKey: focusedTabKey(),
    key,
    mounted: tabIsMounted(tab.tab),
  });
  if (plan === 'tab-press') {
    const routeKey = tabRouteKey(tab.tab);
    if (routeKey) (tabs!.emit as (event: { type: string; target: string; canPreventDefault: boolean }) => unknown)({ type: 'tabPress', target: routeKey, canPreventDefault: true });
  } else if (plan === 'switch') {
    (tabs!.navigate as (name: string) => void)(tab.tab);
  } else if (plan === 'switch-from-above') {
    navigationRef.dispatch(StackActions.popTo('Tabs', { screen: tab.tab }));
  } else {
    navigationRef.dispatch(StackActions.popTo(target.name, target.params));
  }
}

/**
 * A tap on a bar tab outside a league (Your leagues, Fantasy Sim, News): those are plain pages above any open tabs, so the stack pops to
 * the page when it is already open and opens it otherwise.
 */
export function goToOutsideTab(target: { name: string; params?: Record<string, unknown> }): void {
  navigationRef.dispatch(StackActions.popTo(target.name as never, target.params as never));
}
