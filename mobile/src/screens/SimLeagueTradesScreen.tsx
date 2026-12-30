import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueTradesView } from '../components/SimTradesViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueTradesScreen({ route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueTrades'>) {
  return <SimLeagueTradesView id={route.params.id} />;
}
