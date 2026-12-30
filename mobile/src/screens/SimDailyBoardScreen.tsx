import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimDailyLeaderboardView } from '../components/SimDailyViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimDailyBoardScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'SimDailyBoard'>) {
  return <SimDailyLeaderboardView onOpenProfile={(publicId) => navigation.navigate('SimProfile', { publicId })} />;
}
