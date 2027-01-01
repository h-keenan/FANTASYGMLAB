import React, { useMemo } from 'react';
import { ActivityIndicator, StyleProp, View, StyleSheet, ViewStyle } from 'react-native';
import PressableScale from './PressableScale';
import type { HapticIntent } from '../lib/hapticCore';
import { buttonHaptic } from '../lib/pressHaptics';
import { buttonA11y } from '../lib/buttonA11y';

import AppText from './AppText';
import { Icon } from './Icon';
import type { IconName } from '../lib/iconNames';
import { useThemeMode } from '../context/ThemeModeContext';
import { disabledOpacity, radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The one button. Four looks, one height (48) and one radius (10), no gradient, glow or pill:
 * `primary` is dark ink on solid cyan (at most one per card or screen), `secondary` is a plain outline,
 * `ghost` is the text-only button, `danger` is solid red (Delete and other destructive actions only).
 * `loading` swaps the label for a spinner; a disabled button uses the muted fill. Pressed feedback is PressableScale's.
 * `size="sm"` only trims the side padding and label size, never the height. Mirrors web-next's components/Button.tsx.
 */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export const BUTTON_HEIGHT = 48;

export default function Button({
  label,
  onPress,
  variant = 'primary',
  disabled = false,
  loading = false,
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
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const showDisabled = disabled && !loading;
  // With a reason line the caller's style (margins, width, flex) belongs to the wrapper alone; on both it was applied twice.
  const withReason = Boolean(disabled && disabledReason);
  const liveInk = variant === 'primary' ? colors.btnPrimaryInk : variant === 'danger' ? colors.onDanger : variant === 'secondary' ? colors.textPrimary : colors.accent;
  const inkColor = showDisabled ? colors.textTertiary : liveInk;
  // The name stays while the label is swapped for a spinner, and the button reports busy and disabled (lib/buttonA11y.ts).
  const a11y = buttonA11y({ label, accessibilityLabel, loading, disabled, expanded });
  const button = (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={a11y.accessibilityLabel}
      accessibilityState={a11y.accessibilityState}
      testID={testID}
      style={[styles.base, size === 'sm' && styles.baseSm, styles[variant], showDisabled && styles[`${variant}Disabled` as const], loading && styles.disabled, withReason ? null : style]}
      onPress={onPress}
      haptic={buttonHaptic(variant, haptic)}
      disabled={disabled || loading}
    >
      {loading ? (
        <ActivityIndicator color={inkColor} />
      ) : (
        <View style={styles.labelRow}>
          <AppText style={[styles.text, size === 'sm' && styles.textSm, { color: inkColor }]}>
            {label}
          </AppText>
          {trailingIcon ? <Icon name={trailingIcon} size="sm" color={inkColor} /> : null}
        </View>
      )}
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

function createStyles(colors: ThemeColors, isDark: boolean) {
  // Web --color-surface-muted: pure black in dark, the pale chip fill in light.
  const mutedFill = isDark ? colors.background : colors.backgroundElevated;
  return StyleSheet.create({
    labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
    base: {
      minHeight: BUTTON_HEIGHT,
      borderRadius: radii.sm,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    baseSm: { paddingHorizontal: spacing.md },
    primary: { backgroundColor: colors.accentStrong },
    secondary: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.borderStrong },
    ghost: { backgroundColor: 'transparent' },
    danger: { backgroundColor: colors.dangerStrong },
    // Hairline so a disabled filled button never reads as a loose label (web: inset box-shadow).
    primaryDisabled: { backgroundColor: mutedFill, borderWidth: 1, borderColor: colors.borderStrong },
    dangerDisabled: { backgroundColor: mutedFill, borderWidth: 1, borderColor: colors.borderStrong },
    secondaryDisabled: {},
    ghostDisabled: {},
    disabled: { opacity: disabledOpacity },
    reasonWrap: { gap: spacing.xs },
    reason: { fontSize: FS.label, color: colors.textTertiary, textAlign: 'center' },
    text: { fontSize: FS.bodyLg, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
    textSm: { fontSize: FS.bodySm },
  });
}
