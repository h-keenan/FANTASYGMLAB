import React from 'react';
import { StyleSheet, View } from 'react-native';

import FrostedBackdrop from './FrostedBackdrop';
import { useThemeMode } from '../context/ThemeModeContext';

/**
 * Backdrop for the transparent native-stack header (stackScreenOptions sets `headerTransparent`). It is the app's shared frosted
 * fill (FrostedBackdrop, the same glass as the bottom bar and the sheets) with a hairline under it, so rows scrolling beneath the
 * title and the status bar are blurred and tinted instead of printing through the words. The header's own height (status bar
 * inset included) sizes this view, so safe-area handling is inherited. Web twin: the `.shell-header` frosted bar.
 */
export default function HeaderBackdrop() {
  const { colors } = useThemeMode();
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="header-backdrop">
      <FrostedBackdrop />
      <View style={[styles.line, { backgroundColor: colors.hairline }]} />
    </View>
  );
}

const styles = StyleSheet.create({ line: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth } });
