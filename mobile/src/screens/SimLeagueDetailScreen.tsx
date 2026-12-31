import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueDetailView } from '../components/SimLeagueViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueDetailScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueDetail'>) {
  const { id } = route.params;
  return (
    <SimLeagueDetailView
      id={id}
      onLeft={() => navigation.popTo('SimLeagues')}
      onLineup={() => navigation.navigate('SimLeagueLineup', { id })}
      onPlayers={() => navigation.navigate('SimLeaguePlayers', { id })}
      onLeague={() => navigation.navigate('SimLeagueFeed', { id })}
      onOpenLeague={(next) => navigation.navigate('SimLeagueDetail', { id: next })}
      onCommissioner={() => navigation.navigate('SimLeagueCommissioner', { id })}
      onTrades={() => navigation.navigate('SimLeagueTrades', { id })}
      onOpenGauntlet={() => navigation.navigate('SimGauntlet')}
      onChat={() => navigation.navigate('SimLeagueChat', { id })}
      onOpenDraft={() => navigation.navigate('SimLeagueDraft', { id })}
      onSeason={() => navigation.navigate('SimLeagueSeason', { id })}
    />
  );
}
