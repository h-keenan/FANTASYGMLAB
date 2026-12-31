import React from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { FriendAddView } from '../components/friends/FriendAddView';
import type { RootStackParamList } from '../navigation/RootNavigator';

/** fantasygmlab://friends/add/TOKEN. In the signed-out stack too, so a friend sees who it is before they have an account. */
export default function FriendAddScreen({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'FriendAdd'>) {
  return (
    <FriendAddView
      token={route.params.token}
      onSignIn={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('Login' as never))}
      onOpenFriends={() => navigation.replace('Friends')}
    />
  );
}
