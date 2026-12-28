import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { requestOrbMenu } from '../lib/orbEvents';
import { radii, type ThemeColors } from '../theme';

/**
 * The header's one menu button on pages that have no league of their own (Leagues, Moves, Play). It opens the same menu as
 * LeagueHeaderMenu (GmOrb's sheet); league pages use LeagueHeaderMenu, which adds that league's own rows.
 */
export default function MenuHeaderButton() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale style={styles.button} hitSlop={4} accessibilityRole="button" accessibilityLabel="Menu" accessibilityHint="Leagues, Moves, Play, news and account" testID="header-menu" onPress={() => requestOrbMenu()}>
      <Ionicons name="ellipsis-horizontal" size={20} color={colors.textPrimary} />
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    button: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardBorder, borderRadius: radii.pill, width: 44, height: 44 },
  });
}
