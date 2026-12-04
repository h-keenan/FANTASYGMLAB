import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Delta from './Delta';
import { SurfaceChipPill } from './SurfaceChips';
import { useThemeMode } from '../context/ThemeModeContext';
import { lineupSurface, type LineupModelLike } from '../lib/dataSurface';
import { FS, spacing } from '../theme';

/**
 * The lineup model's supporting numbers under the big "+14 lineup pts" figure: weakest spot after the trade, per-week change,
 * the free agent who wins points back, and the win-now vs future split. Each piece hides on its own when the server did not
 * send it. Web twin: components/ui/LineupModelSurface.tsx.
 */
export default function LineupModelSurface({ model }: { model: LineupModelLike | null | undefined }) {
  const { colors } = useThemeMode();
  const s = lineupSurface(model);
  if (!s) return null;
  const line = { color: colors.textSecondary, fontSize: FS.label } as const;
  return (
    <View style={styles.col} testID="lineup-surface">
      {s.worst || s.perWeek !== null ? (
        <View style={styles.row}>
          {s.worst ? <SurfaceChipPill chip={s.worst} testID="lineup-worst" /> : null}
          <Delta value={s.perWeek} decimals={1} suffix=" pts/wk" epsilon={0.05} hideFlat size={FS.caption} testID="lineup-per-week" />
        </View>
      ) : null}
      {s.pickup ? (
        <View style={styles.row} testID="lineup-pickup">
          <AppText style={line}>{s.pickup.text}</AppText>
          <Delta value={s.pickup.recovers} decimals={1} suffix=" pts" size={FS.label} testID="lineup-pickup-delta" />
        </View>
      ) : null}
      {s.split ? (
        <View style={styles.row} testID="lineup-split">
          <AppText style={line}>Win now</AppText>
          <Delta value={s.split.now} size={FS.label} testID="lineup-split-now" />
          <AppText style={line}>Future</AppText>
          <Delta value={s.split.future} size={FS.label} testID="lineup-split-future" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  col: { gap: spacing.xs, marginTop: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
});
