import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import type { SurfaceChip, SurfaceTone } from '../lib/computedSurface';
import { FS, radii, spacing, type ThemeColors } from '../theme';

function toneColor(colors: ThemeColors, tone: SurfaceTone): string {
  if (tone === 'success') return colors.success;
  if (tone === 'warning') return colors.warning;
  if (tone === 'neutral') return colors.textSecondary;
  return colors.accent;
}

/**
 * One small tinted context chip for a computed fact the server sends ("Handcuff: Robinson"). Caption type, pill shape, wraps instead of
 * clipping. Never red. Web twin: components/ui/SurfaceChips.tsx.
 */
export function SurfaceChipPill({ chip, testID = 'surface-chip' }: { chip: SurfaceChip; testID?: string }) {
  const { colors } = useThemeMode();
  const color = toneColor(colors, chip.tone);
  return (
    <View testID={testID} style={[styles.chip, { backgroundColor: `${color}1F` }]}>
      <AppText style={[styles.text, { color }]}>{chip.label}</AppText>
    </View>
  );
}

/** `max` chips plus a "+N" count; `only="hidden"` draws just the extras (the expansion never repeats the face row). */
export function SurfaceChipRow({ chips, max = 2, only = 'visible', testID = 'surface-chips', inline = false }: { chips: readonly SurfaceChip[]; max?: number; only?: 'visible' | 'hidden'; testID?: string; /** Bare siblings (no wrapper row), to share a parent's wrapping row with other chips. */ inline?: boolean }) {
  const { colors } = useThemeMode();
  const visible = chips.slice(0, max);
  const hidden = chips.slice(max);
  const shown = only === 'visible' ? visible : hidden;
  if (shown.length === 0) return null;
  const body = (
    <>
      {shown.map((chip) => (
        <SurfaceChipPill key={chip.key} chip={chip} />
      ))}
      {only === 'visible' && hidden.length > 0 ? <AppText style={[styles.more, { color: colors.textTertiary }]}>{`+${hidden.length}`}</AppText> : null}
    </>
  );
  return inline ? (
    body
  ) : (
    <View style={styles.row} testID={testID}>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  chip: { borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 1, flexShrink: 1 },
  text: { fontSize: FS.caption, fontWeight: '700' },
  more: { fontSize: FS.caption, fontWeight: '700' },
});
