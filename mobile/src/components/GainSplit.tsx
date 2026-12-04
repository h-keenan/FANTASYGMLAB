import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Delta from './Delta';
import { useThemeMode } from '../context/ThemeModeContext';
import type { OfferGainLines } from '../lib/computedSurface';
import { FS, spacing } from '../theme';

/** Who gains what from a built offer: "You gain" (with lineup points as a Delta) and "They gain", in the server's own words. Web twin: components/ui/GainSplit.tsx. */
export default function GainSplit({ gains }: { gains: OfferGainLines }) {
  const { colors } = useThemeMode();
  if (!gains.you && !gains.they) return null;
  return (
    <View style={styles.wrap} testID="gain-split">
      {gains.you ? (
        <View style={styles.col} testID="gain-you">
          <View style={styles.head}>
            <AppText style={[styles.kicker, { color: colors.textTertiary }]}>YOU GAIN</AppText>
            <Delta value={gains.you.points} decimals={1} suffix=" pts" epsilon={0.05} hideFlat size={FS.caption} testID="gain-you-delta" />
          </View>
          {gains.you.text ? <AppText style={[styles.text, { color: colors.textSecondary }]}>{gains.you.text}</AppText> : null}
        </View>
      ) : null}
      {gains.they ? (
        <View style={styles.col} testID="gain-they">
          <AppText style={[styles.kicker, { color: colors.textTertiary }]}>THEY GAIN</AppText>
          {gains.they.text ? <AppText style={[styles.text, { color: colors.textSecondary }]}>{gains.they.text}</AppText> : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  col: { gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.5 },
  text: { fontSize: FS.label, lineHeight: 18 },
});
