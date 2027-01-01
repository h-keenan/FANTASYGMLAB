import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueDraft } from '../components/SimLeagueDraft';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueDraftScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueDraft'>) {
  const { id } = route.params;
  return <SimLeagueDraft id={id} onOpenLeague={() => navigation.replace('SimLeagueDetail', { id })} onStandings={() => navigation.replace('SimLeagueFeed', { id })} />;
}
