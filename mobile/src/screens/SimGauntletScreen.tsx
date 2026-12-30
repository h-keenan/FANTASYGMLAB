import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimGauntletView } from '../components/SimGauntletViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimGauntletScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'SimGauntlet'>) {
  return (
    <SimGauntletView
      onOpenPool={(id) => navigation.navigate('SimLeagueDetail', { id })}
      onOpenLineup={(id) => navigation.navigate('SimLeagueLineup', { id })}
      onOpenNight={(night) => navigation.navigate('SimGauntletNight', { night })}
      onOpenRanked={() => navigation.navigate('SimLeagues')}
    />
  );
}
