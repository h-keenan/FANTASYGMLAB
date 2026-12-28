import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { FriendInvite } from '../components/friends/FriendInvite';
import { friendNormalizeCode } from '../lib/friendLeagues';
import { lobbyNormalizeCode } from '../lib/simLobby';
import type { RootStackParamList } from '../navigation/RootNavigator';

/** fantasygmlab://join/CODE. A friends league shows the invite view; any other code is an ordinary sim lobby and opens exactly as before. */
export default function FriendInviteScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'FriendInvite'>) {
  const code = friendNormalizeCode(route.params.code);
  return (
    <FriendInvite
      code={code}
      onJoined={(joined) => navigation.replace('FriendLeagueHome', { code: joined })}
      onSignIn={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Login' as never))}
      onNotFriend={() => navigation.replace('SimLobbyDetail', { code: lobbyNormalizeCode(route.params.code) })}
    />
  );
}
