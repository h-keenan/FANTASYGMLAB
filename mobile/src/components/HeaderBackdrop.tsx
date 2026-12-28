import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';

/** How far below the header the wash keeps fading to nothing, so no edge is ever drawn. */
const FADE = 36;

/**
 * Backdrop for the transparent native-stack header (RootNavigator sets `headerTransparent`). The page colour is laid over the status
 * bar and title as a wash that thins out smoothly (never a solid band with an edge), so the stadium picture shows through like the
 * approved mockup, while rows scrolling underneath stay dimmed enough that the title and chips remain readable in dark and light mode.
 * The header's own height (status bar inset included) sizes this view, so safe-area handling is inherited. No blur layer: a blur would end on a hard edge.
 */
export default function HeaderBackdrop() {
  const { colors } = useThemeMode();
  return (
    <View style={[StyleSheet.absoluteFill, styles.overflow]} pointerEvents="none">
      <LinearGradient
        colors={[withAlpha(colors.background, 0.9), withAlpha(colors.background, 0.82), withAlpha(colors.background, 0)]}
        locations={[0, 0.62, 1]}
        style={[styles.wash, { bottom: -FADE }]}
        pointerEvents="none"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  overflow: { overflow: 'visible' },
  wash: { position: 'absolute', left: 0, right: 0, top: 0 },
});
