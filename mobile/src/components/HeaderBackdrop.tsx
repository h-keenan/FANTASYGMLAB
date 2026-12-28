import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';

/**
 * Backdrop for the transparent native-stack header (RootNavigator sets `headerTransparent`). The native header clips this view to its
 * own bounds, so the whole fade happens inside it: the page colour stays near solid behind the status bar and the title, so cards
 * scrolling underneath never show through the words, then it thins to nothing over the last strip below the title (no drawn edge).
 * The header's own height (status bar inset included) sizes this view, so safe-area handling is inherited.
 */
export default function HeaderBackdrop() {
  const { colors } = useThemeMode();
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <LinearGradient
        colors={[withAlpha(colors.background, 0.97), withAlpha(colors.background, 0.97), withAlpha(colors.background, 0)]}
        locations={[0, 0.88, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />
    </View>
  );
}
