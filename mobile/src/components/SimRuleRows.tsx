import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import ExpandRow from './ExpandRow';
import { GlyphChip } from './SimSetupParts';
import { useThemeMode } from '../context/ThemeModeContext';
import type { RuleRow } from '../lib/simFriendRules';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * League rules, draft choices and settings as ONE list design: a glyph, a short name on the left, a short value on the right. A row whose
 * server sentence says more than the value opens on tap (the shared ExpandRow); the rest are plain lines. Twin of
 * web-next/src/components/SimRuleRows.tsx.
 */
export function RuleRows({ rows, testID, ariaLabel }: { rows: Pick<RuleRow, 'key' | 'glyph' | 'label' | 'value' | 'detail'>[]; testID?: string; ariaLabel: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (rows.length === 0) return null;
  return (
    <View testID={testID} accessibilityLabel={ariaLabel}>
      {rows.map((row, i) => (
        <View key={row.key} style={i > 0 ? styles.divider : null}>
          <ExpandRow
            leading={<GlyphChip glyph={row.glyph} size={32} />}
            title={row.label}
            value={row.value}
            valueWrap
            label={`${row.label}: ${row.value}`}
            testID={`rule-row-${row.key}`}
          >
            {row.detail ? <AppText style={styles.detail} testID={`rule-detail-${row.key}`}>{row.detail}</AppText> : undefined}
          </ExpandRow>
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.glassDivider },
    detail: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary, paddingBottom: spacing.xs },
  });
}
