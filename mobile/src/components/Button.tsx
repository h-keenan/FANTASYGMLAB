import React, { useMemo } from 'react';
import { ActivityIndicator, StyleProp, View, StyleSheet, ViewStyle } from 'react-native';
import PressableScale from './PressableScale';
import type { HapticIntent } from '../lib/hapticCore';
import { buttonHaptic } from '../lib/pressHaptics';

import AppText from './AppText';
import GlassEdges from './GlassEdges';
import { LinearGradient } from 'expo-linear-gradient';
import PremiumGlow from './PremiumGlow';
import { useThemeMode } from '../context/ThemeModeContext';
import { disabledOpacity, radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The one button, five variants. `primary` is `onAccent` ink on the accent fill (dark ink on dark-theme cyan; never a
 * hard-coded white), `secondary` is outlined (`accent` turns the outline cyan: "View details", "Compare"), `ghost` is a text
 * action, `danger` is the destructive fill, `premium` is dark ink on the gold fill with a soft pulsing gold glow (EVERY
 * premium-related control). `outline` draws `danger` / `premium` as a quiet outlined sibling (Restore purchases) instead of
 * the fill. Replaces the old accentOutline, dangerOutline and premiumOutline variants. `loading` swaps the label for a
 * spinner. Pressed feedback is PressableScale's. Mirrors web-next's components/Button.tsx.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'premium';
/** Internal style key: the five variants plus their outlined / accented forms. */
type LookKey = ButtonVariant | 'dangerOutline' | 'premiumOutline' | 'accentOutline';

export default function Button({
  label,
  onPress,
  variant = 'primary',
  outline = false,
  accent = false,
  disabled = false,
  loading = false,
  disabledReason,
  size = 'md',
  style,
  haptic,
  accessibilityLabel,
  testID,
  expanded,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  /** Outlined form of `danger` / `premium`. Ignored by the other variants. */
  outline?: boolean;
  /** Cyan outline for `secondary`. Ignored by the other variants. */
  accent?: boolean;
  disabled?: boolean;
  loading?: boolean;
  /** Why the button is disabled ("Pick one to continue"). Shown as a short line under it while disabled. Mirrors web. */
  disabledReason?: string;
  /** `sm` mirrors web's size="sm" (compact padding, 12px label). */
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
  /** Override the press haptic. Default: a light impact on primary actions (primary, premium, danger, accented secondary), none on quiet variants; use 'success' for a claim / save. */
  haptic?: HapticIntent | false;
  /** Screen-reader name when the visible label alone is ambiguous ("Restore" on every row of a list). */
  accessibilityLabel?: string;
  testID?: string;
  /** A disclosure button ("See all", "Why"): reports expanded / collapsed to the screen reader. */
  expanded?: boolean;
}) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  // Web parity: a disabled (not loading) button swaps to the muted surface
  // fill + muted ink (filled variants) or muted ink + strong border
  // (outline/ghost) instead of fading; loading keeps the opacity fade.
  const showDisabled = disabled && !loading;
  // The variantLook key: one of the five variants, or its outlined / accented form.
  const variantLook: LookKey =
    variant === 'danger' && outline ? 'dangerOutline' : variant === 'premium' && outline ? 'premiumOutline' : variant === 'secondary' && accent ? 'accentOutline' : variant;
  const liveInk =
    variantLook === 'primary'
      ? colors.btnPrimaryInk
      : variantLook === 'danger'
      ? colors.onAccent
      : variantLook === 'premium'
        ? colors.onPremium
        : variantLook === 'premiumOutline'
          ? colors.premium
          : variantLook === 'secondary'
            ? colors.textPrimary
            : variantLook === 'dangerOutline'
              ? colors.danger
              : colors.accent;
  // Liquid Glass phase 1: live primary (gradient + specular), secondary (glass fill + specular) and danger (specular only).
  const glassy = !showDisabled && (variantLook === 'primary' || variantLook === 'danger' || variantLook === 'secondary');
  const inkColor = showDisabled ? colors.textTertiary : liveInk;
  const button = (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
      testID={testID}
      style={[
        styles.base,
        size === 'sm' && styles.baseSm,
        styles[variantLook],
        showDisabled && styles[`${variantLook}Disabled` as const],
        loading && styles.disabled,
        variantLook !== 'premium' && style]}
      onPress={onPress}
      haptic={buttonHaptic(variantLook, haptic)}
      disabled={disabled || loading}
    >
      {glassy ? (
        <>
          {variantLook === 'primary' ? <LinearGradient pointerEvents="none" colors={[...colors.btnPrimaryGradient]} style={styles.fill} /> : null}
          <GlassEdges radius={radii.md} specular={variantLook === 'primary' ? colors.btnSpecularPrimary : colors.btnSpecularSecondary} />
        </>
      ) : null}
      {loading ? (
        <ActivityIndicator color={inkColor} />
      ) : (
        <AppText style={[styles.text, size === 'sm' && styles.textSm, { color: inkColor }]}>{label}</AppText>
      )}
    </PressableScale>
  );
  if (disabled && disabledReason) {
    return (
      <View style={[styles.reasonWrap, style]}>
        {button}
        <AppText style={styles.reason}>{disabledReason}</AppText>
      </View>
    );
  }
  if (variantLook !== 'premium') return button;
  // The glow wraps the button; layout props (alignSelf/margin/flex) go on the wrapper so it sizes the same.
  return (
    <PremiumGlow radius={radii.md} active={!(disabled || loading)} style={style}>
      {button}
    </PremiumGlow>
  );
}

function createStyles(colors: ThemeColors, isDark: boolean) {
  // Web --color-surface-muted: pure black in dark, the pale chip fill in light.
  const mutedFill = isDark ? colors.background : colors.backgroundElevated;
  return StyleSheet.create({
    base: {
      minHeight: 44,
      borderRadius: radii.md,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    fill: { ...StyleSheet.absoluteFillObject },
    baseSm: { minHeight: 44, paddingVertical: spacing.sm, paddingHorizontal: spacing.md },
    primary: { backgroundColor: colors.accentStrong },
    secondary: { backgroundColor: colors.glassInput, borderWidth: 1, borderColor: colors.borderStrong },
    ghost: { backgroundColor: 'transparent' },
    premium: { backgroundColor: colors.premiumFill },
    premiumOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.premium },
    danger: { backgroundColor: colors.danger },
    dangerOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.danger },
    accentOutline: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.accent },
    // Hairline so a disabled filled button never reads as a loose label (web: inset box-shadow).
    primaryDisabled: { backgroundColor: mutedFill, borderWidth: 1, borderColor: colors.borderStrong },
    premiumDisabled: { backgroundColor: mutedFill, borderWidth: 1, borderColor: colors.borderStrong },
    dangerDisabled: { backgroundColor: mutedFill, borderWidth: 1, borderColor: colors.borderStrong },
    secondaryDisabled: { backgroundColor: 'transparent' },
    ghostDisabled: {},
    premiumOutlineDisabled: { borderColor: colors.borderStrong },
    dangerOutlineDisabled: { borderColor: colors.borderStrong },
    accentOutlineDisabled: { borderColor: colors.borderStrong },
    disabled: { opacity: disabledOpacity },
    reasonWrap: { gap: spacing.xs },
    reason: { fontSize: FS.label, color: colors.textTertiary, textAlign: 'center' },
    text: { fontSize: FS.bodyLg, fontWeight: '700' },
    textSm: { fontSize: FS.bodySm },
  });
}
