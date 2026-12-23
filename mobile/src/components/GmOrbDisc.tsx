import React, { useMemo } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import BrandMark from './BrandMark';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { shadows, type ThemeColors } from '../theme';

/**
 * The GM orb's disc (FD mark + menu cue on the dark glass disc with the cyan rim). ONE look for both homes: floating
 * (GmOrb.tsx, 48) and inside the footer pill (AppFooter.tsx, 44). Never restyled per screen.
 */
export default function GmOrbDisc({ size, onPress, accessibilityLabel, accessibilityHint, hitSlop, style }: { size: number; onPress: () => void; accessibilityLabel: string; accessibilityHint?: string; hitSlop?: { top: number; bottom: number; left: number; right: number }; style?: StyleProp<ViewStyle> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale
      style={[styles.orb, { width: size, height: size, borderRadius: size / 2 }, style]}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      hitSlop={hitSlop}
    >
      {/* BrandMark is the transparent, theme-tinted FD mark, so the disc's own backgroundColor shows through around it. */}
      <BrandMark width={28} height={19} />
      {/* A logo is not a menu: the persistent menu cue replaces the old "GM" caption. */}
      <Ionicons name="menu" size={13} color={colors.accent} style={styles.cue} />
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    orb: {
      overflow: 'hidden',
      borderWidth: 1.5,
      borderColor: 'rgba(103,232,249,0.55)',
      // `background` (true black in dark mode), not `surface`: the disc blends into the OLED backdrop instead of reading grey.
      backgroundColor: colors.background,
      alignItems: 'center',
      justifyContent: 'center',
      ...shadows.orbGlow,
    },
    cue: { marginTop: 1 },
  });
}
