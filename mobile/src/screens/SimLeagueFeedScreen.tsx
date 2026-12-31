import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueFeedView } from '../components/SimLeagueLineupViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueFeedScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueFeed'>) {
  const { id } = route.params;
  return (
    <SimLeagueFeedView
      id={id}
      go={{ onHome: () => navigation.navigate('SimLeagueDetail', { id }), onTeam: () => navigation.navigate('SimLeagueLineup', { id }), onPlayers: () => navigation.navigate('SimLeaguePlayers', { id }), onTrades: (link) => navigation.navigate('SimLeagueTrades', { id, ...(link ?? {}) }), onLeague: () => undefined }}
    />
  );
}
