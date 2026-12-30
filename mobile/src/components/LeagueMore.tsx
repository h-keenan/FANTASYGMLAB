import React from 'react';
import { View } from 'react-native';

import CompactModule from './CompactModule';
import DashboardGuessCard from './DashboardGuessCard';
import Button from './Button';
import { ExpandRow } from './ExpandRow';
import { requestNameMatch } from '../lib/orbEvents';
import LeaguePulseCard from './LeaguePulseCard';
import { leaguePulseHighlights } from '../lib/leaguePulse';
import type { TeamRanking } from '../lib/api';

/**
 * League activity and the two mini-games (Guess the Player, Name match), collapsed to ONE line each, on the League tab (they are league color and play, not
 * decisions, so they no longer sit on Today). A line opens its full card. Web twin: components/LeagueMore.tsx.
 */
/** `onOpenRecap` is omitted for a league that has no weekly recap (an imported league), so the activity card shows without a link. */
export default function LeagueMore({ teams, leagueId, leagueName, onOpenRecap }: { teams: TeamRanking[] | null | undefined; leagueId: string; leagueName: string; onOpenRecap?: () => void }) {
  const hasActivity = Boolean(teams && leaguePulseHighlights(teams).length > 0);
  return (
    <CompactModule
      id="league.more"
      title="League extras"
      testID="league-more"
      tone="muted"
      parts={[
        ...(hasActivity ? [{ key: 'a', text: 'League activity' }] : []),
        { key: 'g', text: '2 mini-games' },
      ]}
    >
      <View testID="more-rows">
        {hasActivity && teams ? (
          <ExpandRow label="League activity" title="League activity" caption="Most active manager, streaks" testID="more-league-activity">
            <LeaguePulseCard teams={teams} leagueId={leagueId} leagueName={leagueName} onPress={onOpenRecap} />
          </ExpandRow>
        ) : null}
        <ExpandRow label="Guess the Player" title="Guess the Player" caption="Today's round" testID="more-guess-player">
          <DashboardGuessCard />
        </ExpandRow>
        <ExpandRow label="Name match" title="Name match" caption="Match names to faces" testID="more-name-match">
          <Button label="Play today's round" variant="secondary" onPress={requestNameMatch} testID="more-name-match-open" />
        </ExpandRow>
      </View>
    </CompactModule>
  );
}
