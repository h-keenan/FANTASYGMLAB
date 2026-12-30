import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueProfileView } from '../components/SimLeagueRankViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimProfileScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimProfile'>) {
  return <SimLeagueProfileView publicId={route.params.publicId} onBoard={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('SimLeaderboard'))} />;
}
