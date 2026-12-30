import { useEffect, useState } from 'react';

import { getLastLeague, subscribeLastLeague, type LastLeague } from './lastLeague';

/**
 * The league the person last opened, for league-less screens (News, Trade
 * History, Community) that want a "next step" into a league page. `null`
 * until read and when there is none, so the link is simply not shown.
 * Re-read whenever it is set, cleared or synced, so a removed league stops showing.
 */
export function useLastLeague(): LastLeague | null {
  const [league, setLeague] = useState<LastLeague | null>(null);
  useEffect(() => {
    let cancelled = false;
    const read = () => {
      void getLastLeague().then((last) => {
        if (!cancelled) setLeague(last);
      });
    };
    read();
    const off = subscribeLastLeague(read);
    return () => {
      cancelled = true;
      off();
    };
  }, []);
  return league;
}
