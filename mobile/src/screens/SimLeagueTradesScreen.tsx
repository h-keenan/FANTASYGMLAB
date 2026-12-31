import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueTradesView } from '../components/SimLeagueLineupViews';
import { tradeLinkFrom } from '../lib/simFriendTrades';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueTradesScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueTrades'>) {
  const { id, partner, get, give } = route.params;
  const params: Record<string, string | undefined> = { partner, get, give };
  const link = tradeLinkFrom((key) => params[key]);
  return (
    <SimLeagueTradesView
      id={id}
      link={link}
      go={{
        onHome: () => navigation.navigate('SimLeagueDetail', { id }),
        onTeam: () => navigation.navigate('SimLeagueLineup', { id }),
        onPlayers: () => navigation.navigate('SimLeaguePlayers', { id }),
        onTrades: (next) => navigation.navigate('SimLeagueTrades', { id, ...(next ?? {}) }),
        onLeague: () => navigation.navigate('SimLeagueFeed', { id }),
      }}
    />
  );
}
