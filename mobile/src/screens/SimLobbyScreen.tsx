import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLobbyHubView } from '../components/SimLobbyViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLobbyScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'SimLobby'>) {
  return <SimLobbyHubView onOpen={(code) => navigation.navigate('SimLobbyDetail', { code })} onCreate={() => navigation.navigate('SimLobbyCreate')} onOpenLeague={(id) => navigation.navigate('SimLeagueDetail', { id })} />;
}
