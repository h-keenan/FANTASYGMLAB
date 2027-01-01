import React, { useCallback } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLobbyCommissionerView } from '../components/SimCommissionerViews';
import { lobbyNormalizeCode } from '../lib/simLobby';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLobbyCommissionerScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLobbyCommissioner'>) {
  const onCode = useCallback((code: string) => navigation.setParams({ code }), [navigation]);
  return <SimLobbyCommissionerView code={lobbyNormalizeCode(route.params.code)} onCode={onCode} />;
}
