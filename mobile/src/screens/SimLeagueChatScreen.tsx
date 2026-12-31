import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { SimLeagueChatView } from '../components/SimChatViews';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function SimLeagueChatScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'SimLeagueChat'>) {
  return <SimLeagueChatView id={route.params.id} onProfile={(publicId) => navigation.navigate('SimProfile', { publicId })} />;
}
