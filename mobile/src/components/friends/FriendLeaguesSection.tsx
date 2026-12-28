import React, { useEffect, useState } from 'react';
import { View } from 'react-native';

import LeagueCrest from '../LeagueCrest';
import SectionHeading from '../SectionHeading';
import { ListRow, Surface } from '../kit';
import { api } from '../../lib/api';
import { MY_LEAGUES_LABEL, leagueRowLine, myLeaguesFrom, type FriendLeague } from '../../lib/friendLeagues';
import { spacing } from '../../theme';

/**
 * The way back into a friends league: the person's own friends leagues, listed where their leagues already are. Renders nothing
 * until the server answers with at least one league, and nothing at all when friends leagues are unavailable (production today),
 * so a screen that includes it is unchanged. Web twin: web-next/src/components/friends/FriendLeaguesSection.tsx.
 */
export function FriendLeaguesSection({ onOpen }: { onOpen: (code: string) => void }) {
  const [leagues, setLeagues] = useState<FriendLeague[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => api.getMyFriendLeagues())
      .then((res) => {
        if (!cancelled) setLeagues(myLeaguesFrom(res));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (leagues.length === 0) return null;
  return (
    <View style={{ gap: spacing.sm, marginTop: spacing.md }} testID="friend-leagues-section">
      <SectionHeading title={MY_LEAGUES_LABEL} />
      <Surface open padding="none">
        {leagues.map((l) => (
          <ListRow
            key={l.code}
            avatar={<LeagueCrest leagueId={l.code} name={l.name} size={40} />}
            title={l.name}
            subtitle={leagueRowLine(l)}
            chevron
            onPress={() => onOpen(l.code)}
            accessibilityLabel={`${l.name}, ${leagueRowLine(l)}`}
          />
        ))}
      </Surface>
    </View>
  );
}
