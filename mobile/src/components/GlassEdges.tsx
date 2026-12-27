import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { useThemeMode } from '../context/ThemeModeContext';
import { LOOK } from '../lib/look';
import type { ThemeColors } from '../theme';

/**
 * The shared edge treatment for every frosted surface. It draws NOTHING while lib/look.ts says `surface: 'solid'` (the "Apple dark" look),
 * so the highlight/shade lines cannot reappear per screen; it is also where they come back. Frosted treatment: Draws, inside its parent (which must be
 * `position: relative`-like and clip nothing it needs): a 1px top-edge specular highlight, an optional bottom inner shade,
 * and an optional top-down sheen. Values are the `glassSpecular` / `glassShade` / `glassSheen` tokens (lib/glass.ts, web
 * `--glass-specular` / `--glass-shade` / `--glass-sheen`). Never intercepts touches, never animates, no blur.
 */
export default function GlassEdges({
  radius,
  specular,
  shade = false,
  sheen = false,
}: {
  /** The parent's corner radius, so the lines stop short of the curve. */
  radius: number;
  /** Override the specular color (button variants); default is the card token. */
  specular?: string;
  shade?: boolean;
  sheen?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors, radius), [colors, radius]);
  const spec = specular ?? colors.glassSpecular;
  if (LOOK.surface !== 'frosted') return null;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {sheen ? <LinearGradient colors={[colors.glassSheen, 'rgba(255,255,255,0)']} locations={[0, 0.6]} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} /> : null}
      <LinearGradient
        colors={['rgba(255,255,255,0)', spec, spec, 'rgba(255,255,255,0)']}
        locations={[0, 0.12, 0.88, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.top}
      />
      {shade ? <View style={styles.bottom} /> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors, radius: number) {
  const inset = Math.round(radius * 0.5);
  return StyleSheet.create({
    top: { position: 'absolute', top: 0, left: inset, right: inset, height: 1 },
    bottom: { position: 'absolute', bottom: 0, left: inset, right: inset, height: 1, backgroundColor: colors.glassShade },
  });
}
