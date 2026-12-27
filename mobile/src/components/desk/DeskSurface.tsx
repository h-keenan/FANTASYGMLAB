import React, { type ReactNode } from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

import { useThemeMode } from '../../context/ThemeModeContext';
import { LOOK } from '../../lib/look';
import { useReduceTransparency } from '../../lib/useReduceTransparency';
import { radii } from '../../theme';

/**
 * THE DESK ONLY (founder decision 2026-12-27): the one app file that paints blur and fades. scripts/check_look.mjs lists it in
 * ALLOWED_FILES, and check_look.test.mjs fails any other Desk file that blurs or fades and any non-Desk file that imports this.
 * Driven by lib/look.ts `deskWindow`. It draws no halo and no coloured shadow. Frosted is a blur on iOS only; Android, Reduce
 * Transparency, and `deskWindow: 'solid'` all draw the flat themed card, so text contrast is the theme's own everywhere.
 */
export function FrostedSurface({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const { colors, isDark } = useThemeMode();
  const reduceTransparency = useReduceTransparency();
  const frosted = LOOK.deskWindow === 'frosted' && !reduceTransparency && Platform.OS === 'ios';
  if (frosted) {
    return (
      <BlurView intensity={40} tint={isDark ? 'dark' : 'light'} style={[styles.card, { borderColor: colors.borderStrong }, style]}>
        {children}
      </BlurView>
    );
  }
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style]}>{children}</View>;
}

/** A team colour on the right fading out to the left (the league panel). `color` is a solid hex; the left side stays clear. */
export function TeamBand({ color }: { color: string }) {
  return <LinearGradient pointerEvents="none" colors={['transparent', color]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={styles.band} />;
}

/** The two teams' colours fading into each other (an NFL row). Each team's text sits at its own end in its own ink. */
export function TeamFade({ from, to, children, style }: { from: string; to: string; children: ReactNode; style?: ViewStyle }) {
  return (
    <LinearGradient colors={[from, to]} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={[styles.fade, style]}>
      {children}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  band: { position: 'absolute', top: 0, right: 0, bottom: 0, width: '46%' },
  fade: { borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
