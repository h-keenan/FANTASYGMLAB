import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLobbyDetailView } from '../components/SimLobbyViews';
import { lobbyNormalizeCode } from '../lib/simLobby';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLobbyDetailScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLobbyDetail'>) {
  return (
    <SimLobbyDetailView
      code={lobbyNormalizeCode(route.params.code)}
      onGone={() => navigation.replace('SimLobby')}
      onOpenHub={() => navigation.replace('SimLobby')}
      onOpenDraft={(gameId) => navigation.navigate('GmGame', { gameId })}
    />
  );
}
