import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeaguePlayersView } from '../components/SimLeagueLineupViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeaguePlayersScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeaguePlayers'>) {
  const { id } = route.params;
  return (
    <SimLeaguePlayersView
      id={id}
      go={{ onHome: () => navigation.navigate('SimLeagueDetail', { id }), onTeam: () => navigation.navigate('SimLeagueLineup', { id }), onPlayers: () => undefined, onTrades: (link) => navigation.navigate('SimLeagueTrades', { id, ...(link ?? {}) }), onLeague: () => navigation.navigate('SimLeagueFeed', { id }) }}
    />
  );
}
