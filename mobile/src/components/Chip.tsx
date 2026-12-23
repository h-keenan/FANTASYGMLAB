import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import AppText from './AppText';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { KIT_MIN_TARGET, PRIMITIVE_TEST_IDS } from '../lib/uiPrimitives';
import { fontWeights, radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * THE filter chip (kit foundation; twin of web-next/src/components/ui/Chip.tsx, same props). Pill, 44pt target, semibold
 * label, bold + cyan tint when selected, dimmed and inert when disabled. Presses through PressableScale, so the shared press
 * feedback applies and Reduce Motion drops the shrink. For "All / QB / RB / WR" filters; a short two-to-four option switch
 * is a SegmentedControl, not a row of chips.
 */
export default function Chip({
  label,
  selected = false,
  disabled = false,
  onPress,
  testID = PRIMITIVE_TEST_IDS.chip,
}: {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      style={[styles.chip, selected && styles.selected, disabled && styles.disabled]}
    >
      <AppText style={[styles.label, selected && styles.labelSelected]}>{label}</AppText>
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    chip: {
      minHeight: KIT_MIN_TARGET,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.borderStrong,
      backgroundColor: colors.glass,
    },
    selected: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
    disabled: { opacity: 0.5 },
    label: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    labelSelected: { color: colors.accentOnTint, fontWeight: fontWeights.bold },
  });
}
