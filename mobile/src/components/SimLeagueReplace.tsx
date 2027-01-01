import React, { useEffect, useRef } from 'react';

import { SkeletonCard } from './Skeleton';
import { LeagueScroll } from './SimLeagueChrome';

/**
 * A friends league page with nothing to show yet (the season review before the season is over, the draft room of a league with no live draft
 * open or coming) has no entry either, so opening it goes to the league's standings page. `onGo` REPLACES the page in the stack, so Back from the
 * standings is not sent here again. Web twin: web-next/src/components/SimLeagueReplace.tsx.
 */
export function SimLeagueReplaceWithStandings({ onGo }: { onGo: () => void }) {
  const go = useRef(onGo);
  go.current = onGo;
  useEffect(() => {
    go.current();
  }, []);
  return (
    <LeagueScroll>
      <SkeletonCard rows={4} />
    </LeagueScroll>
  );
}
