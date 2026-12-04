import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Delta from './Delta';
import { SurfaceChipPill } from './SurfaceChips';
import { useThemeMode } from '../context/ThemeModeContext';
import type { AdpSignals } from '../lib/dataSurface';
import { FS, spacing } from '../theme';

/**
 * Live draft: how the room is moving on a player. Face = a "Value" / "Reach" chip and a riser / faller `Delta` (ADP going earlier is
 * green, later is amber); two items at most, each hides on its own. Web twin: components/ui/AdpSignals.tsx.
 */
export function AdpFaceSignals({ signals }: { signals: AdpSignals | null }) {
  if (!signals || (!signals.verdict && signals.riser === null)) return null;
  return (
    <View style={styles.row} testID="adp-face-signals">
      {signals.verdict ? <SurfaceChipPill chip={signals.verdict} testID="adp-verdict" /> : null}
      <Delta value={signals.riser} decimals={1} label="ADP" epsilon={0.04} hideFlat size={FS.caption} testID="adp-riser" />
    </View>
  );
}

/** Expansion: sample size, the format-independent rank and the Est. SF gap versus our rank. */
export function AdpDetailLine({ signals }: { signals: AdpSignals | null }) {
  const { colors } = useThemeMode();
  if (!signals || (!signals.drafts && !signals.canonical && signals.estSfDelta === null)) return null;
  const text = { color: colors.textSecondary, fontSize: FS.caption } as const;
  return (
    <View style={styles.row} testID="adp-detail">
      {signals.canonical ? <AppText style={text} testID="adp-canonical">{signals.canonical}</AppText> : null}
      {signals.drafts ? <AppText style={text} testID="adp-drafts">{signals.drafts}</AppText> : null}
      {signals.estSfDelta !== null ? (
        <View style={styles.row}>
          <AppText style={text}>Est. SF vs our rank</AppText>
          <Delta value={signals.estSfDelta} decimals={1} size={FS.caption} testID="adp-est-sf-delta" />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
});
