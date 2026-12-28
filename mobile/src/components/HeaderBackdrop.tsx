import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

import { useThemeMode } from '../context/ThemeModeContext';
import { LOOK } from '../lib/look';

/**
 * Backdrop for the transparent native-stack header (RootNavigator sets `headerTransparent`). A solid page-colored view fully covers the
 * status bar + header area, so scrolling rows never run through the title. The header's own height (status bar inset included) sizes
 * this view, so safe-area handling is inherited. A blur layer is added only when lib/look.ts says `surface: 'frosted'`.
 */
export default function HeaderBackdrop() {
  const { colors, isDark } = useThemeMode();
  return (
    <View style={[StyleSheet.absoluteFill, styles.overflow]} pointerEvents="none">
      {LOOK.surface === 'frosted' && Platform.OS === 'ios' ? <BlurView intensity={40} tint={isDark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />
      {/* A short fade under the solid band, so the header melts into the stadium picture instead of ending on a hard edge. */}
      <LinearGradient colors={[colors.background, 'transparent']} style={styles.fade} pointerEvents="none" />
    </View>
  );
}

const styles = StyleSheet.create({
  overflow: { overflow: 'visible' },
  fade: { position: 'absolute', left: 0, right: 0, bottom: -18, height: 18 },
});
