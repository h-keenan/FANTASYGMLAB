import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueLeaderboardView } from '../components/SimLeagueRankViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeaderboardScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'SimLeaderboard'>) {
  return <SimLeagueLeaderboardView onOpenProfile={(publicId) => navigation.navigate('SimProfile', { publicId })} />;
}
