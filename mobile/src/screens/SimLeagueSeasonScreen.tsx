import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueSeasonView } from '../components/SimLeagueLineupViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueSeasonScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueSeason'>) {
  const { id } = route.params;
  return <SimLeagueSeasonView id={id} onResults={() => navigation.navigate('SimLeagueDetail', { id })} onStandings={() => navigation.replace('SimLeagueFeed', { id })} />;
}
