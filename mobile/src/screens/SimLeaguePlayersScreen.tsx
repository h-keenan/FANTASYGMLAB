import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeaguePlayersView } from '../components/SimLeagueLineupViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeaguePlayersScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeaguePlayers'>) {
  const { id } = route.params;
  return <SimLeaguePlayersView id={id} onLineup={() => navigation.goBack()} />;
}
