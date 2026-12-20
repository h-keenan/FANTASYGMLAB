import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import { useThemeMode } from '../context/ThemeModeContext';
import { useVerdictScorecard } from '../lib/useVerdictScorecard';
import {
  SCORECARD_COPY,
  dateRangeLine,
  rowLine,
  scorecardSummary,
  visibleRows,
  type VerdictScorecard as Card,
} from '../lib/verdictScorecard';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * "How right our verdicts were": hit rate by verdict type with the sample size and date range, from the public scorecard
 * (GET /v1/public/verdict-scorecard). Compact, tap to expand. A rate shows only past the minimum sample; green marks a rate at
 * or above half, and a lower rate is plain text, never red. Web twin: web-next/src/components/VerdictScorecard.tsx; wording:
 * lib/verdictScorecard.ts.
 */
export function VerdictScorecardView({ card }: { card: Card }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const rows = visibleRows(card);
  const range = dateRangeLine(card.overall?.first_date ?? null, card.overall?.last_date ?? null);
  const parts = scorecardSummary(card).map((text, index) => ({
    key: `s${index}`,
    text,
    strong: index === 0,
    tone: index === 0 && (card.overall?.hit_rate ?? null) !== null && (card.overall?.hit_rate ?? 0) >= 0.5 ? ('success' as const) : undefined,
  }));

  return (
    <CompactModule id="verdict-scorecard" title={SCORECARD_COPY.title} parts={parts} icon="trends" testID="verdict-scorecard">
      {rows.length === 0 ? (
        <AppText style={styles.secondary}>{SCORECARD_COPY.empty}</AppText>
      ) : (
        <View style={styles.rows} testID="verdict-scorecard-rows">
          {rows.map((row) => (
            <View key={row.kind} style={styles.row}>
              <AppText style={styles.primary}>{row.label}</AppText>
              <AppText style={[styles.value, row.hit_rate !== null && row.hit_rate >= 0.5 ? styles.good : null]}>{rowLine(row)}</AppText>
            </View>
          ))}
        </View>
      )}
      {range ? <AppText style={styles.muted}>{range}</AppText> : null}
      <AppText style={styles.muted}>{SCORECARD_COPY.caveat}</AppText>
    </CompactModule>
  );
}

/** Loads the public scorecard; a failed read says so briefly instead of leaving a blank. */
export default function VerdictScorecard() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { card, failed } = useVerdictScorecard();
  if (failed) {
    return (
      <CompactModule id="verdict-scorecard" title={SCORECARD_COPY.title} parts={[{ key: 'err', text: 'Could not load right now', strong: true }]} testID="verdict-scorecard-error">
        <AppText style={styles.secondary}>{SCORECARD_COPY.loadError}</AppText>
      </CompactModule>
    );
  }
  return card ? <VerdictScorecardView card={card} /> : null;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    rows: { gap: spacing.xs },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.md },
    primary: { fontSize: FS.bodySm, color: colors.textPrimary },
    value: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'right', flexShrink: 1 },
    good: { color: colors.success },
    secondary: { fontSize: FS.bodySm, color: colors.textSecondary },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
