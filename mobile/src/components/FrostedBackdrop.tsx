import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';

import { useThemeMode } from '../context/ThemeModeContext';
import { LOOK } from '../lib/look';
import { useReduceTransparency } from '../lib/useReduceTransparency';

/**
 * THE shared frosted fill for the app's floating chrome: the bottom bar, sheets, menus and pop-ups (web twin: the --sheet-glass-*,
 * --pill-glass-* and --pop-glass-* tokens in ui.css). One live blur, never inside a list row: cards in a list use the tinted
 * translucent `colors.glass` fill instead. The tint over the blur is strong (78%) so small text keeps 4.5:1. The solid fallback
 * (`colors.sheetBacking`) is used on Android, when Reduce Transparency is on, and when lib/look.ts says "solid". Absolutely
 * positioned: put it first inside the surface, which supplies the size; `radius` / `topRadius` round the corners.
 */
export default function FrostedBackdrop({ radius = 0, topRadius }: { radius?: number; topRadius?: number }) {
  const { colors, isDark } = useThemeMode();
  const reduce = useReduceTransparency();
  const corners = topRadius != null
    ? { borderTopLeftRadius: topRadius, borderTopRightRadius: topRadius }
    : { borderRadius: radius };
  const fill = [StyleSheet.absoluteFill, corners, { overflow: 'hidden' as const }];
  if (LOOK.surface !== 'frosted' || Platform.OS !== 'ios' || reduce) {
    return <View pointerEvents="none" style={[fill, { backgroundColor: colors.sheetBacking }]} testID="frosted-backdrop-solid" />;
  }
  return (
    <BlurView pointerEvents="none" intensity={50} tint={isDark ? 'dark' : 'light'} style={fill} testID="frosted-backdrop">
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.sheetBacking, opacity: 0.78 }]} />
    </BlurView>
  );
}
