import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StackActions } from '@react-navigation/routers';

import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { navigationRef } from '../navigation/navigationRef';
import { radii, type ThemeColors } from '../theme';

/**
 * The way back to The Desk from inside a league. Every league page's header carries it next to the league switcher (it is rendered
 * by LeagueSwitcherHeaderButton, which all of them already use), so it is one tap from Roster, Players, Waivers, Matchup and the rest,
 * and those pages and their tabs are otherwise untouched. popTo reuses the Desk already in the stack.
 */
export default function DeskHeaderButton() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale
      style={styles.button}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Back to The Desk"
      testID="header-desk"
      onPress={() => {
        if (navigationRef.isReady()) navigationRef.dispatch(StackActions.popTo('Desk'));
      }}
    >
      <Ionicons name="home-outline" size={18} color={colors.textPrimary} />
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    button: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardBorder, borderRadius: radii.pill, width: 40, height: 40 },
  });
}
