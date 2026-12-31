import { useEffect } from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import type { RootStackParamList } from '../navigation/RootNavigator';

/**
 * The old friend-leagues link or route: that backend does not exist (the server answers friend_leagues_unavailable), so an old link lands on
 * Social. Real friends leagues live under the Sim leagues pages.
 */
export default function FriendLeagueCreateScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  useEffect(() => {
    navigation.replace('Friends', { tab: 'friends' });
  }, [navigation]);
  return null;
}
