import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { FriendLeagueCreate } from '../components/friends/FriendLeagueCreate';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function FriendLeagueCreateScreen({ navigation }: NativeStackScreenProps<RootStackParamList, 'FriendLeagueCreate'>) {
  return <FriendLeagueCreate onCreated={(code) => navigation.replace('FriendLeagueInvite', { code })} />;
}
