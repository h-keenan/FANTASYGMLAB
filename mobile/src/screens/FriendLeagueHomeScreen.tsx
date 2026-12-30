import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { FriendLeagueHome } from '../components/friends/FriendLeagueHome';
import { friendNormalizeCode } from '../lib/friendLeagues';
import type { RootStackParamList } from '../navigation/RootNavigator';

export default function FriendLeagueHomeScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'FriendLeagueHome'>) {
  const code = friendNormalizeCode(route.params.code);
  return (
    <FriendLeagueHome
      code={code}
      onInvite={() => navigation.navigate('FriendLeagueInvite', { code })}
      onLesson={(key) => navigation.navigate('Lesson', { lessonKey: key, code })}
      onPractice={(gameId) => navigation.navigate('GmGame', { gameId })}
      onLeft={() => navigation.popToTop()}
      onJoin={() => navigation.replace('FriendInvite', { code })}
    />
  );
}
