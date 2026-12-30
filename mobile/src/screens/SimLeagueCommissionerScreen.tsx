import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueCommissionerView } from '../components/SimCommissionerViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueCommissionerScreen({ route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueCommissioner'>) {
  return <SimLeagueCommissionerView id={route.params.id} />;
}
