import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors } from '../theme';

/**
 * The thin progress bar of a step flow (welcome steps). `label` is the spoken position ("Step 2 of 5"). With a known `total` the bar
 * fills `value / total`; without one (the level question, before the path is chosen) it shows a fixed early share.
 * Twin: web-next/src/components/ui/StepProgress.tsx.
 */
export default function StepProgress({ label, value, total }: { label: string; value: number; total: number | null }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const share = total ? Math.min(1, value / total) : 0.2;
  return (
    <View
      style={styles.track}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={total ? { min: 1, max: total, now: value, text: label } : { text: label }}
    >
      <View style={[styles.fill, { width: `${Math.round(share * 100)}%` }]} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    track: { flex: 1, height: spacing.xs, borderRadius: radii.pill, backgroundColor: colors.accentMuted, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: radii.pill, backgroundColor: colors.accentStrong },
  });
}
