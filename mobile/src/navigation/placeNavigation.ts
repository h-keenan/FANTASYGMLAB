import { StackActions } from '@react-navigation/routers';

import { setLastLeague } from '../lib/lastLeague';
import type { Place } from '../lib/headerPlace.ts';
import { rememberRoute, routeForSwitch } from '../lib/placeMemory.ts';
import { placeForRoute } from '../lib/placeRoutes.ts';
import { navigationRef } from './navigationRef';
import { TAB_STACK_PAGES } from './routeTable';

/**
 * Switching place from the header: one navigation, to the page last seen in that place (lib/placeMemory.ts), else the place's home. A tab root
 * or a page above the tabs opens by name (the root router builds, or for another league rebuilds, the Tabs host: navigation/tabsRouter.ts), so
 * Back from there is one step. Call it after the switcher has closed (lib/afterOverlays.ts closeOverlaysThen).
 */
export function goToPlace(place: Place): void {
  if (!navigationRef.isReady()) return;
  const target = routeForSwitch(place);
  // The league the app opens to next time, and the one the footer names when no page shows a league.
  if (place.kind === 'league') void setLastLeague({ leagueId: place.leagueId, leagueName: place.leagueName || 'League' });
  navigationRef.dispatch(StackActions.popTo(target.name as never, target.params as never));
}

/** Called on every page change (the footer, mounted once at the root, is where): remembers the page for its place. */
export function trackPlacePage(routeName: string | undefined, params: object | undefined): void {
  const place = placeForRoute(routeName, params);
  if (!place || !routeName || routeName === 'Friends') return; // Social only passes through a place
  // A league's detail pages (a player, a matchup) belong to the tab they were opened from, which has its own history: remember the section.
  if ((TAB_STACK_PAGES as readonly string[]).includes(routeName)) return;
  rememberRoute(place, routeName, params);
}
