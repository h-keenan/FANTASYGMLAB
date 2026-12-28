import React, { useEffect } from 'react';
import { View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';

import { SkeletonPage } from '../components/Skeleton';
import { getLastLeague } from '../lib/lastLeague';

/**
 * The retired Desk route. A deep link, a push tap or saved navigation state that still says "Desk" is sent to the dashboard
 * (Today) of the last league opened, else to Leagues (which jumps into the default league, or shows the first-league choices).
 * It replaces itself, so it never stays in the back stack.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- navigation prop of a stack screen
export function DeskRedirectScreen({ navigation }: any) {
  const headerHeight = useHeaderHeight();
  useEffect(() => {
    let on = true;
    void getLastLeague().then((last) => {
      if (!on) return;
      if (last) navigation.replace('Dashboard', last);
      else navigation.replace('Home');
    });
    return () => {
      on = false;
    };
  }, [navigation]);
  return (
    <View style={{ flex: 1, paddingTop: headerHeight }}>
      <SkeletonPage label="your dashboard" layout="dashboard" />
    </View>
  );
}
