import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { FS, fontWeights, radii, spacing, type ThemeColors } from '../theme';

export interface QuickFact {
  label: string;
  value: ReactNode;
  /** A quieter second part after the value ("3 games"). */
  note?: string;
}

/**
 * Facts as one glass card of rows (small label over the value, a thin divider between rows). The quick view's Overview uses it for the
 * Fantasy Sim's "This season" and scouting read, so a single fact is a full-width row, never half of a two-column grid. Twin of web QuickFactCard.
 */
export default function QuickFactCard({ facts, testID }: { facts: QuickFact[]; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (facts.length === 0) return null;
  return (
    <View style={styles.card} testID={testID}>
      {facts.map((fact, i) => (
        <View key={fact.label} style={[styles.row, i > 0 ? styles.divider : null]} accessible accessibilityLabel={`${fact.label}: ${typeof fact.value === 'string' ? fact.value : ''}${fact.note ? `, ${fact.note}` : ''}`}>
          <AppText style={styles.label}>{fact.label}</AppText>
          <AppText style={styles.value}>
            {fact.value}
            {fact.note ? <AppText style={styles.note}>{` · ${fact.note}`}</AppText> : null}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { backgroundColor: colors.glassInset, borderRadius: radii.md, paddingHorizontal: spacing.md },
    row: { gap: 2, paddingVertical: spacing.sm },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    label: { fontSize: FS.label, fontWeight: fontWeights.bold, color: colors.textTertiary },
    value: { fontSize: FS.body, color: colors.textPrimary },
    note: { fontSize: FS.body, color: colors.textTertiary },
  });
}
