import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

import GlassPanel from '../GlassPanel';
import { useThemeMode } from '../../context/ThemeModeContext';
import { LOOK } from '../../lib/look';
import { useReduceTransparency } from '../../lib/useReduceTransparency';
import { radii, type ThemeColors } from '../../theme';

/**
 * The Desk's one panel surface (twin of web's components/desk/DeskWindow.tsx), shared by every home panel and by the Desk's
 * rows so a look change is made once. lib/look.ts `deskWindow` picks frosted or solid. Frosted uses the app's own GlassPanel
 * (a blur on iOS; Android draws its tinted solid) and falls back to the flat grey card under Reduce Transparency. Text colors
 * come from the theme on both, so contrast holds in light and dark.
 */
export default function DeskWindow({ children, style, testID }: { children: ReactNode; style?: ViewStyle; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reduceTransparency = useReduceTransparency();
  if (LOOK.deskWindow === 'frosted' && !reduceTransparency) {
    return (
      <View testID={testID} style={style}>
        <GlassPanel frosted>{children}</GlassPanel>
      </View>
    );
  }
  return (
    <View testID={testID} style={[styles.solid, style]}>
      {children}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({ solid: { backgroundColor: colors.surface, borderRadius: radii.lg, overflow: 'hidden' } });
}
