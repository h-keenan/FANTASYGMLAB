import React, { useMemo } from 'react';
import { ActivityIndicator, StyleProp, View, StyleSheet, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import PressableScale from './PressableScale';
import type { HapticIntent } from '../lib/hapticCore';
import { buttonHaptic } from '../lib/pressHaptics';
import { buttonA11y } from '../lib/buttonA11y';
import { withAlpha } from '../lib/tradeSideLabels';

import AppText from './AppText';
import { Icon } from './Icon';
import type { IconName } from '../lib/iconNames';
import { useThemeMode } from '../context/ThemeModeContext';
import { layout, radii, spacing, type ThemeColors, FS, fontWeights } from '../theme';

/**
 * The one button (approved 2026-12-31). One capsule shape and one height (52; `size="sm"` is the compact 44 for rows and cards).
 * `primary` is the main button: a soft top-to-bottom gradient, a light top edge and a quiet glow (`colors.btnMain*`, both themes);
 * `secondary` is a quiet outline, `ghost` is text only, `danger` is solid red (Delete and other destructive actions only).
 * `loading` keeps the label in the layout (so the width never jumps and a screen reader still reads it) and draws a spinner over it;
 * the button is disabled while it works, so it cannot submit twice. Pressed feedback (a slight scale and dim, off under Reduce Motion)
 * is PressableScale's. A disabled button uses the muted fill. Mirrors web-next's components/Button.tsx.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export const BUTTON_HEIGHT = layout.buttonHeight;

export default function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
  loadingLabel,
  disabledReason,
  size = 'md',
  style,
  haptic,
  accessibilityLabel,
  testID,
  expanded,
  trailingIcon,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  /** Short words beside the spinner while it works ("Checking Sleeper…"). Room for them is kept from the start, so the width never changes. Mirrors web. */
  loadingLabel?: string;
  /** Why the button is disabled ("Pick one to continue"). Shown as a short line under it while disabled. Mirrors web. */
  disabledReason?: string;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
  /** Override the press haptic. Default: a light impact on primary and danger, none on quiet variants; use 'success' for a claim / save. */
  haptic?: HapticIntent | false;
  /** Screen-reader name when the visible label alone is ambiguous ("Restore" on every row of a list). */
  accessibilityLabel?: string;
  testID?: string;
  /** A disclosure button ("See all", "Why"): reports expanded / collapsed to the screen reader. */
  expanded?: boolean;
  /** A shared Icon after the label (web: `Add now in Sleeper <Icon arrow-up-right>`); takes the label's ink color, decorative. */
  trailingIcon?: IconName;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const showDisabled = disabled && !loading;
  // With a reason line the caller's style (margins, width, flex) belongs to the wrapper alone; on both it was applied twice.
  const withReason = Boolean(disabled && disabledReason);
  const liveInk = variant === 'primary' ? colors.btnPrimaryInk : variant === 'danger' ? colors.onDanger : variant === 'secondary' ? colors.textPrimary : colors.accent;
  const inkColor = showDisabled ? colors.textTertiary : liveInk;
  // The name stays while the spinner covers the label, and the button reports busy and disabled (lib/buttonA11y.ts).
  const a11y = buttonA11y({ label, accessibilityLabel, loading, disabled, expanded });
  const main = variant === 'primary' && !showDisabled;
  const button = (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={a11y.accessibilityLabel}
      accessibilityState={a11y.accessibilityState}
      testID={testID}
      style={[styles.base, size === 'sm' && styles.baseSm, main ? styles.mainShadow : null, styles[variant], showDisabled && styles[`${variant}Disabled` as const], withReason ? null : style]}
      onPress={onPress}
      haptic={buttonHaptic(variant, haptic)}
      disabled={disabled || loading}
    >
      {main ? (
        <View style={styles.clip} pointerEvents="none">
          <LinearGradient colors={[colors.btnMainFrom, colors.btnMainTo]} style={StyleSheet.absoluteFill} />
          <View style={styles.edge} />
        </View>
      ) : null}
      <View style={[styles.labelRow, loading && styles.labelHidden]}>
        <AppText style={[styles.text, (size === 'sm' || variant === 'ghost') && styles.textSm, { color: inkColor }]}>{label}</AppText>
        {trailingIcon ? <Icon name={trailingIcon} size="sm" color={inkColor} /> : null}
      </View>
      {loadingLabel ? (
        // A zero-height copy keeps the button wide enough for the working words before they show.
        <View style={styles.reserve} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <WorkingRow label={loadingLabel} color={inkColor} small={size === 'sm' || variant === 'ghost'} styles={styles} />
        </View>
      ) : null}
      {loading ? (
        loadingLabel ? (
          <View style={styles.working} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <WorkingRow spinning label={loadingLabel} color={inkColor} small={size === 'sm' || variant === 'ghost'} styles={styles} />
          </View>
        ) : (
          <ActivityIndicator color={inkColor} style={styles.spinner} />
        )
      ) : null}
    </PressableScale>
  );
  if (withReason) {
    return (
      <View style={[styles.reasonWrap, style]}>
        {button}
        <AppText style={styles.reason}>{disabledReason}</AppText>
      </View>
    );
  }
  return button;
}

function WorkingRow({ label, color, small, spinning = false, styles }: { label: string; color: string; small: boolean; spinning?: boolean; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.workingRow}>
      {spinning ? <ActivityIndicator size="small" color={color} /> : <View style={styles.spinnerRoom} />}
      <AppText style={[styles.text, small && styles.textSm, { color }]}>{label}</AppText>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  // One disabled look in both themes (web: --btn-disabled-fill / --btn-disabled-edge): a flat grey fill, a faint edge, grey words.
  const disabledLook = { backgroundColor: withAlpha(colors.textPrimary, 0.12), borderWidth: 1, borderColor: withAlpha(colors.textPrimary, 0.1) };
  return StyleSheet.create({
    labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
    labelHidden: { opacity: 0 },
    spinner: { ...StyleSheet.absoluteFillObject },
    base: {
      minHeight: layout.buttonHeight,
      borderRadius: radii.pill,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xl,
      alignItems: 'center',
      justifyContent: 'center',
    },
    baseSm: { minHeight: layout.buttonHeightCompact, paddingHorizontal: spacing.lg },
    // The quiet glow sits outside the capsule, so the shadow goes on a view that does not clip (iOS shadow; Android elevation is off on purpose).
    mainShadow: { shadowColor: colors.btnMainGlow, shadowOpacity: 1, shadowRadius: spacing.lg, shadowOffset: { width: 0, height: spacing.sm } },
    clip: { ...StyleSheet.absoluteFillObject, borderRadius: radii.pill, overflow: 'hidden' },
    edge: { position: 'absolute', top: 0, left: 0, right: 0, height: spacing.xl, borderTopWidth: 1, borderColor: colors.btnMainEdge, borderTopLeftRadius: radii.pill, borderTopRightRadius: radii.pill },
    primary: { backgroundColor: colors.btnMainTo },
    secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.borderStrong },
    ghost: { backgroundColor: 'transparent' },
    danger: { backgroundColor: colors.dangerStrong },
    primaryDisabled: disabledLook,
    dangerDisabled: disabledLook,
    secondaryDisabled: disabledLook,
    reserve: { height: 0, overflow: 'hidden' },
    working: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
    workingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    spinnerRoom: { width: 20 },
    ghostDisabled: {},
    reasonWrap: { gap: spacing.xs },
    reason: { fontSize: FS.label, color: colors.textTertiary, textAlign: 'center' },
    text: { fontSize: FS.titleSm, fontWeight: fontWeights.semibold, textAlign: 'center', flexShrink: 1 },
    textSm: { fontSize: FS.body },
  });
}
