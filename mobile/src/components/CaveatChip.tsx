import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Delta from './Delta';
import PressableScale from './PressableScale';
import { Collapse } from './Presence';
import { useThemeMode } from '../context/ThemeModeContext';
import type { WeatherNote } from '../lib/computedSurface';
import { FS, radii, spacing } from '../theme';
import Icon from './Icon';

/**
 * An honesty caveat as a chip ("Win % assumes 2 projected starters"). Amber dot, readable secondary text, never red. With a `note` the chip is a button that opens
 * the server's plain-words explanation under it. Web twin: components/ui/CaveatChip.tsx.
 */
export function CaveatChip({ label, note, testID = 'caveat-chip' }: { label: string; note?: string | null; testID?: string }) {
  const { colors } = useThemeMode();
  const [open, setOpen] = useState(false);
  const color = colors.warning;
  const pill = (
    <View style={[styles.pill, { backgroundColor: `${color}1F` }]}>
      {/* Amber is the mark (a small dot), the words are the readable secondary text colour (amber text on a pale card was low contrast). */}
      <View style={[styles.dot, { backgroundColor: color }]} />
      <AppText style={[styles.text, { color: colors.textSecondary }]}>{label}{note ? <>{' '}<Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textSecondary} /></> : null}</AppText>
    </View>
  );
  if (!note) return <View testID={testID} style={styles.wrap}>{pill}</View>;
  return (
    <View testID={testID} style={styles.wrap}>
      <PressableScale onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded: open }} style={styles.press}>
        {pill}
      </PressableScale>
      <Collapse open={open}>
        <AppText style={[styles.note, { color: colors.textSecondary }]} testID={`${testID}-note`}>
          {note}
        </AppText>
      </Collapse>
    </View>
  );
}

/** "Weather: Heavy rain forecast: passing outlook lowered  ▼ 2.1 pts" under a player; nothing without a reason. */
export function WeatherNoteLine({ note, testID = 'weather-note' }: { note: WeatherNote | null | undefined; testID?: string }) {
  const { colors } = useThemeMode();
  if (!note) return null;
  return (
    <View style={styles.weatherRow} testID={testID}>
      <AppText style={[styles.weatherKicker, { color: colors.warning }]}>WEATHER</AppText>
      <AppText style={[styles.weatherText, { color: colors.textSecondary }]}>{note.reason}</AppText>
      <Delta value={note.delta} decimals={1} suffix=" pts" epsilon={0.04} hideFlat size={FS.caption} testID={`${testID}-delta`} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'flex-start', gap: spacing.xs },
  press: { minHeight: 44, justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { fontSize: FS.caption, fontWeight: '700' },
  note: { fontSize: FS.label, lineHeight: 18 },
  weatherRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  weatherKicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.5 },
  weatherText: { fontSize: FS.caption, flexShrink: 1 },
});
