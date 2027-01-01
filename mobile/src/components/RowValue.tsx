import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Money from './Money';
import { useThemeMode } from '../context/ThemeModeContext';
import { fontWeights, type ThemeColors, FS } from '../theme';

export type RowValueTone = 'default' | 'money' | 'success' | 'danger' | 'warning';

/**
 * THE trailing number of a player row (module 3): ONE plain number, 17 bold, in the normal text colour, with a small muted 12 label
 * under it ("Value", "Overall", "Projected"). Colour only when it means something that already has a colour: green for money and a
 * positive change, red for an injury, yellow for Questionable. Twin of web-next/src/components/ui/RowValue.tsx.
 */
export default function RowValue({ value, label, tone = 'default', testID = 'row-trailing' }: { value: React.ReactNode; label?: React.ReactNode; tone?: RowValueTone; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const color = tone === 'money' || tone === 'success' ? colors.success : tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : colors.textPrimary;
  return (
    <View style={styles.box} testID={testID}>
      <AppText style={[styles.value, { color }]}>{typeof value === 'string' ? <Money>{value}</Money> : value}</AppText>
      {label ? (typeof label === 'string' ? <AppText style={styles.label}>{label}</AppText> : label) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    box: { alignItems: 'flex-end', flexShrink: 0 },
    value: { fontSize: FS.titleSm, fontWeight: fontWeights.bold, fontVariant: ['tabular-nums'], textAlign: 'right' },
    label: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
