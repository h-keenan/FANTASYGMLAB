import { useEffect, useState } from 'react';
import { DeviceEventEmitter } from 'react-native';

import { getLastLeague } from './lastLeague';

/** Fired after the league switch on The Desk changes the current league, so the bottom bar re-reads it without a route change. */
export const LAST_LEAGUE_CHANGED_EVENT = 'fd:last-league-changed';

/**
 * The league the person last opened. League-less screens use it for a "next step" into a league page, and the bottom bar uses it
 * as the league Team, Trades and Players act on from The Desk, More and Learn. Re-read when the route changes (pass the route
 * name) or the Desk's league switch fires. Null until read and when there is none (those tabs then open the connect state).
 */
export function useLastLeague(routeName?: string): { leagueId: string; leagueName: string } | null {
  const [last, setLast] = useState<{ leagueId: string; leagueName: string } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(LAST_LEAGUE_CHANGED_EVENT, () => setTick((n) => n + 1));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    let cancelled = false;
    getLastLeague().then((value) => {
      if (!cancelled) setLast(value);
    });
    return () => {
      cancelled = true;
    };
  }, [routeName, tick]);
  return last;
}
