import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { FriendsView } from '../components/friends/FriendsView';
import type { RootStackParamList } from '../navigation/RootNavigator';

/** Friends: find, requests, league invites, your friends. Web twin: web-next/src/app/friends/page.tsx. */
export default function FriendsScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'Friends'>) {
  return <FriendsView onViewLeague={(code) => navigation.navigate('SimLobbyDetail', { code })} />;
}
