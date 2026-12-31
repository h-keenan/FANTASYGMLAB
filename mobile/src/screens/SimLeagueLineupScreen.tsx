import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueLineupView } from '../components/SimLeagueLineupViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueLineupScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueLineup'>) {
  const { id } = route.params;
  return (
    <SimLeagueLineupView
      id={id}
      go={{ onHome: () => navigation.navigate('SimLeagueDetail', { id }), onTeam: () => undefined, onPlayers: () => navigation.navigate('SimLeaguePlayers', { id }), onTrades: (link) => navigation.navigate('SimLeagueTrades', { id, ...(link ?? {}) }), onLeague: () => navigation.navigate('SimLeagueFeed', { id }) }}
    />
  );
}
