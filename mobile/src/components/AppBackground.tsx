import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { useThemeMode } from '../context/ThemeModeContext';
import { LOOK } from '../lib/look';

/**
 * The app's single page background, mounted ONCE at the navigation root (RootNavigator) behind every regular screen. While
 * lib/look.ts says `background: "ambient"` it is the dark blue stadium picture (assets/stadium-bg.jpg, our own render, 780px
 * wide). It is a still picture: nothing moves, so Reduce Motion needs no special case, and there is no glow behind text.
 * Light mode has its own daylight version of the same picture (assets/stadium-bg-light.jpg): a pale wash over the dark one either hid
 * the stadium or dragged text contrast under 4.5:1. Its darkest pixel keeps muted text readable (lib/appBackground.test.ts pins it).
 * In "plain" it renders nothing and the page is the flat colour.
 * The Desk has its own backdrop (DeskBackdrop) and does not use this.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const STADIUM = require('../../assets/stadium-bg.jpg');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const STADIUM_LIGHT = require('../../assets/stadium-bg-light.jpg');

export default function AppBackground() {
  const { isDark } = useThemeMode();
  if (LOOK.background !== 'ambient') return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="app-background-stadium">
      <Image source={isDark ? STADIUM : STADIUM_LIGHT} contentFit="cover" style={StyleSheet.absoluteFill} />
      {isDark ? <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.25)' }]} /> : null}
    </View>
  );
}
