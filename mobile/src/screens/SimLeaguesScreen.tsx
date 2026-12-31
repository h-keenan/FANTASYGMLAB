import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimGauntletCard } from '../components/SimGauntletViews';
import { SimLeaguesHomeView } from '../components/SimLeagueViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeaguesScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'SimLeagues'>) {
  return <SimLeaguesHomeView onOpen={(id) => navigation.navigate('SimLeagueDetail', { id })} onLeaderboard={() => navigation.navigate('SimLeaderboard')} onFriends={() => navigation.navigate('SimLobby')} gauntletSlot={<SimGauntletCard onOpen={() => navigation.navigate('SimGauntlet')} />} />;
}
