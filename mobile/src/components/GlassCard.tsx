import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import CardFrost, { FrostScope } from './CardFrost';
import GlassEdges from './GlassEdges';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { normalizeSurfacePadding, normalizeSurfaceVariant, PRIMITIVE_TEST_IDS, type SurfacePadding, type SurfaceVariant } from '../lib/uiPrimitives';
import { radii, spacing, type ThemeColors } from '../theme';

/**
 * Surface decision table (which card to reach for; none of these is deprecated,
 * they do different jobs, so a screen-local `colors.glass + glassBorder +
 * radii.*` copy is the thing to migrate here):
 *   static content card .......... GlassCard (this file)
 *   pressable / raised sheen ..... AnimatedCard
 *   semantic left rail ........... AccentCard (AnimatedCard + 3pt rail)
 *   one-off blurred hero/header .. GlassPanel (live blur, never in lists)
 *   stat tile with percentile .... MetricCard (label/value/bar, not a container)
 *
 * Static (non-pressable) liquid-glass card: the `lib/glass.ts` fill + rim,
 * `radii.lg` (web panel radius), 1.5 hairline border. Replaces the per-screen copies of
 * "backgroundColor: colors.glass + glassBorder + radii.md" (Players, Waivers,
 * PlayerCompare filter cards and grid cells). Use AnimatedCard when the card
 * is pressable or needs the raised-sheen treatment. `compact` uses
 * `spacing.sm` padding (grid cells); `padding` picks sm/md/lg explicitly and
 * `radius` picks `radii.md` (14) for the denser in-page cards that never took
 * the web panel radius, so those migrate here with no visual change.
 *
 * Kit props (twin of web-next/src/components/ui/Surface.tsx, same names): `variant` ('default' | 'primary', same as
 * `primary`), `padding` ('none' | 'sm' | 'md' | 'lg') and `onPress` (the whole card becomes one 44pt button). The legacy
 * `compact`, `primary` and `radius` props keep working; a card with none of the new props renders exactly as before.
 */
export default function GlassCard({
  children,
  compact,
  padding,
  radius = 'lg',
  primary,
  variant,
  onPress,
  accessibilityLabel,
  style,
  testID,
}: {
  children: React.ReactNode;
  compact?: boolean;
  /** Overrides `compact`. Default md. `none` for a card that holds a ListRow group. */
  padding?: SurfacePadding;
  /** Kit name for `primary`: 'primary' is the one accent-glow module. */
  variant?: SurfaceVariant;
  /** Makes the whole card one button (min 44pt). Without it the card is a plain View. */
  onPress?: () => void;
  /** Spoken name when the card is a button. */
  accessibilityLabel?: string;
  radius?: 'md' | 'lg';
  /** The ONE accent-glow module of the screen (web `.glass-surface--primary`). Never on tiles, rows or lists. */
  primary?: boolean;
  /** Accepted and ignored: a card is always a frosted card in the combined look (callers written for the flat look keep working). */
  open?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const pad = padding ? normalizeSurfacePadding(padding) : compact ? 'sm' : 'md';
  const isPrimary = primary || (variant !== undefined && normalizeSurfaceVariant(variant) === 'primary');
  const cardStyle = [styles.card, radius === 'md' && styles.radiusMd, isPrimary && styles.primary, styles[pad], onPress && styles.tap, style];
  const inner = (
    <>
      <CardFrost radius={radius === 'md' ? radii.md : radii.lg} />
      {/* Top-edge catch-light: the first layer of web's --glass-bg (white 8% fading out by 34% of the height). */}
      <LinearGradient
        pointerEvents="none"
        colors={[colors.glassHighlight, 'rgba(255,255,255,0)']}
        locations={[0, 0.34]}
        style={[styles.highlight, radius === 'md' && styles.radiusMd]}
      />
      <GlassEdges radius={radius === 'md' ? radii.md : radii.lg} shade />
      <FrostScope>{children}</FrostScope>
    </>
  );
  if (onPress) {
    return (
      <PressableScale testID={testID ?? PRIMITIVE_TEST_IDS.surface} style={cardStyle} onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
        {inner}
      </PressableScale>
    );
  }
  return (
    <View testID={testID} style={cardStyle}>
      {inner}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.glass,
      borderRadius: radii.lg, // web --radius-panel (20)
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
    },
    radiusMd: { borderRadius: radii.md },
    highlight: { ...StyleSheet.absoluteFillObject, borderRadius: radii.lg },
    primary: {
      borderColor: colors.glassGlowBorder,
      shadowColor: colors.glassGlowShadow,
      shadowOpacity: 0.24,
      shadowRadius: 17,
      shadowOffset: { width: 0, height: 0 },
      elevation: 6,
    },
    tap: { minHeight: 44 },
    none: { padding: 0 },
    sm: { padding: spacing.sm },
    md: { padding: spacing.md },
    lg: { padding: spacing.lg },
  });
}
