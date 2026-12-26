import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLobbyCreateView } from '../components/SimLobbyViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLobbyCreateScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'SimLobbyCreate'>) {
  return <SimLobbyCreateView onCreated={(code) => navigation.replace('SimLobbyDetail', { code })} />;
}
