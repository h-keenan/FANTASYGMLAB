import React from 'react';
import { View } from 'react-native';

import { useThemeMode } from '../context/ThemeModeContext';
import { positionColor } from '../theme';

/**
 * Colour with meaning: the 3px left accent bar of a shared player row, in the player's POSITION colour (the "who"). Absolutely
 * positioned at the row's left edge; renders nothing for an unknown position. Web twin: the `pos-accent` class (globals.css).
 */
export default function PositionAccentBar({ position }: { position: string | null | undefined }) {
  const { isDark } = useThemeMode();
  const color = position ? positionColor(position, isDark, '') : '';
  if (!color) return null;
  return (
    <View
      pointerEvents="none"
      testID="position-accent-bar"
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{ position: 'absolute', left: 0, top: 6, bottom: 6, width: 3, borderTopRightRadius: 3, borderBottomRightRadius: 3, backgroundColor: color }}
    />
  );
}
