import React, { useMemo } from 'react';
import { Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';

import { useThemeMode } from '../context/ThemeModeContext';
import { LOOK } from '../lib/look';
import { radii, type ThemeColors } from '../theme';

interface GlassPanelProps {
  /** Overrides lib/look.ts `surface` for one caller (the Desk's own switch, `deskWindow`). Android and Reduce Transparency stay solid. */
  frosted?: boolean;
  style?: ViewStyle | ViewStyle[];
  children: React.ReactNode;
}

/**
 * A solid surface for one-off hero/header treatments (a live blur only when lib/look.ts says `surface: 'frosted'`) (not
 * list rows — a live blur per scrolling row is expensive, so AnimatedCard
 * uses a flat tinted surface instead). iOS gets a real blur; Android falls
 * back to a tinted solid, since Android's blur renderer is heavier and less
 * consistent across devices.
 */
export default function GlassPanel({ style, children, frosted }: GlassPanelProps) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if ((frosted ?? LOOK.surface === 'frosted') && Platform.OS === 'ios') {
    return (
      <BlurView intensity={40} tint={isDark ? 'dark' : 'light'} style={[styles.panel, style]}>
        {children}
      </BlurView>
    );
  }
  return <View style={[styles.panel, styles.androidFallback, style]}>{children}</View>;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    panel: {
      borderRadius: radii.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.borderStrong,
      overflow: 'hidden',
    },
    androidFallback: {
      backgroundColor: colors.glass,
    },
  });
}
