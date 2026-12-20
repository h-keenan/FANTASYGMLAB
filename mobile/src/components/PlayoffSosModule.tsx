import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import { useThemeMode } from '../context/ThemeModeContext';
import { sosSummaryTexts, sosTopRows, vsAvgLine, type PlayoffSos } from '../lib/playoffSosView';
import { usePlayoffSos } from '../lib/usePlayoffSos';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * Playoff schedule strength inside the Playoff Odds panel: the easiest playoff schedule at each position, tap to expand to the
 * top few per position. Same public read and wording as the web page /fantasy-playoff-strength-of-schedule (lib/playoffSosView.ts).
 * Green marks a favorable schedule (opponents allow more than average); an unfavorable one is plain text, never red.
 */
export function PlayoffSosView({ sos }: { sos: PlayoffSos }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const parts = sosSummaryTexts(sos).map((text, index) => ({ key: `s${index}`, text, strong: index > 0 }));
  const groups = sosTopRows(sos, 3);
  return (
    <CompactModule id="playoff-odds.sos" title="Playoff schedule strength" parts={parts} icon="trends" testID="playoff-sos">
      {groups.map((group) => (
        <View key={group.pos} style={styles.group}>
          <AppText style={styles.heading}>{`${group.pos}: easiest schedules`}</AppText>
          {group.rows.map((row) => (
            <View key={row.team} style={styles.row}>
              <View style={styles.left}>
                <AppText style={styles.team}>{`${row.rank}. ${row.team}`}</AppText>
                <AppText style={styles.muted}>{row.schedule}</AppText>
              </View>
              <AppText style={[styles.value, row.favorable ? styles.good : null]}>{vsAvgLine(row.pct)}</AppText>
            </View>
          ))}
        </View>
      ))}
      <AppText style={styles.muted}>Rank 1 is the easiest: opponents allow the most points per game to that position. It measures defenses, not your player.</AppText>
    </CompactModule>
  );
}

export default function PlayoffSosModule() {
  const sos = usePlayoffSos();
  return sos ? <PlayoffSosView sos={sos} /> : null;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    group: { gap: spacing.xs, marginBottom: spacing.sm },
    heading: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.md },
    left: { flex: 1 },
    team: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textPrimary },
    value: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'right' },
    good: { color: colors.success },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
