import { CommonActions } from '@react-navigation/native';

import { clearLastLeague, getLastLeague } from '../lib/lastLeague';
import { notifyLastLeagueChanged } from '../lib/lastLeagueStore';
import { navigationRef } from './navigationRef';
import { tabsLeague } from './tabsHandle';
import { TABS_ROUTE } from './routeTable';
import { clearParkedTabsFor } from './tabsRouter';

/**
 * A league was archived or removed: nothing may keep using it. The "last league" is cleared when it is that one, and the open
 * Tabs host is dropped from the stack when it shows that league, so the bottom bar stops naming it (it names the tabs' league
 * before the remembered one). The bar is told either way, so it reads both again.
 */
export async function forgetLeague(leagueId: string): Promise<void> {
  clearParkedTabsFor(leagueId);
  if (tabsLeague()?.leagueId === leagueId && navigationRef.isReady()) {
    const state = navigationRef.getRootState();
    const routes = (state?.routes ?? []).filter((r) => r.name !== TABS_ROUTE || (r.params as { lg?: unknown } | undefined)?.lg !== leagueId);
    const top = state?.routes[state.index];
    // The page on top is never pulled out from under the person: the dead league's tabs are dropped only when something else is showing.
    if (state && top && routes.length > 0 && routes.length < state.routes.length && top.name !== TABS_ROUTE) {
      navigationRef.dispatch(CommonActions.reset({ index: routes.findIndex((r) => r.key === top.key), routes } as Parameters<typeof CommonActions.reset>[0]));
      clearParkedTabsFor(leagueId);
    }
  }
  try {
    const last = await getLastLeague();
    if (last?.leagueId === leagueId) await clearLastLeague();
  } catch {
    // Best-effort, like the rest of the last-league store.
  }
  notifyLastLeagueChanged();
}
