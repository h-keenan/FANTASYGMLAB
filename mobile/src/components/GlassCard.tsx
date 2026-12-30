import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import CardFrost, { FrostScope, useInsideCard } from './CardFrost';
import GlassEdges from './GlassEdges';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { normalizeSurfacePadding, normalizeSurfaceVariant, PRIMITIVE_TEST_IDS, type SurfacePadding, type SurfaceVariant } from '../lib/uiPrimitives';
import { layout, radii, spacing, type ThemeColors } from '../theme';

/**
 * Surface decision table (which card to reach for; none of these is deprecated,
 * they do different jobs, so a screen-local `colors.glass + glassBorder +
 * radii.*` copy is the thing to migrate here):
 *   static content card .......... GlassCard (this file)
 *   pressable card ............... GlassCard `onPress` (AnimatedCard is the same card under its old name)
 *   card with a gap between parts  AccentCard (GlassCard + gap)
 *   stat tile with percentile .... MetricCard (the one stat tile; rows of them use StatTiles)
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
  // One padding inside every card (layout.cardPadding): `md` and `lg` are the same 16, `compact` is only a hint the card no longer needs.
  const pad = padding ? normalizeSurfacePadding(padding) : 'md';
  void compact;
  const isPrimary = primary || (variant !== undefined && normalizeSurfaceVariant(variant) === 'primary');
  // A card inside a card is web's `.glass-nested`: a light tint with one catch-light, never a second sheet of dark glass over the first
  // (two fills and two sheens stacked is what made opened modules look muddy).
  const nested = useInsideCard() && !isPrimary;
  const cardStyle = [styles.card, radius === 'md' && styles.radiusMd, isPrimary && styles.primary, nested && styles.nested, styles[pad], onPress && styles.tap, style];
  const inner = nested ? (
    <>
      <GlassEdges radius={radii.md} />
      <FrostScope>{children}</FrostScope>
    </>
  ) : (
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

/** The card's fill, rim and corner: the one surface definition (the desk panel and every other card-like wrapper reuse it). */
export function cardSurface(colors: ThemeColors) {
  return {
    backgroundColor: colors.glass,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.glassBorder,
  } as const;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: cardSurface(colors),
    radiusMd: { borderRadius: radii.md },
    nested: { backgroundColor: colors.glassInset, borderColor: colors.hairline, borderRadius: radii.md },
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
    sm: { padding: spacing.md },
    md: { padding: layout.cardPadding },
    lg: { padding: layout.cardPadding },
  });
}
