import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimGauntletNightView } from '../components/SimGauntletViews';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { parseNight } from '../lib/simGauntlet';

export default function SimGauntletNightScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimGauntletNight'>) {
  return <SimGauntletNightView night={parseNight(route.params.night)} onOpenGauntlet={() => navigation.navigate('SimGauntlet')} />;
}
