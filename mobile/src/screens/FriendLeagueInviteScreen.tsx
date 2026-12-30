import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { FriendLeagueInvite } from '../components/friends/FriendLeagueInvite';
import { friendNormalizeCode } from '../lib/friendLeagues';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function FriendLeagueInviteScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'FriendLeagueInvite'>) {
  const code = friendNormalizeCode(route.params.code);
  return <FriendLeagueInvite code={code} onHome={() => navigation.replace('FriendLeagueHome', { code })} onBack={() => navigation.popToTop()} onJoin={() => navigation.replace('FriendInvite', { code })} />;
}
