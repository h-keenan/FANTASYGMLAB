import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Surface from './GlassCard';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { REAL_ATTRIBUTION, realClaimsText, realWeekLines, realWeekShort } from '../lib/simReal';
import type { SimCaps } from '../lib/simSource';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

export type RealNoteScreen = 'home' | 'players' | 'other';

/**
 * Where a real NFL league's week stands, as ONE short line about right now with a tap to read how it works. League home shows the line and the tap;
 * the Players page shows only when claims run; other pages show nothing. Web twin: web-next/src/components/SimRealWeek.tsx.
 */
export function SimRealWeekNote({ caps, screen = 'home' }: { caps: SimCaps; screen?: RealNoteScreen }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  if (!caps.real || !caps.real_week || screen === 'other') return null;
  if (screen === 'players') {
    const claims = realClaimsText(caps.real_week).split('. ')[0];
    return claims ? <AppText style={styles.body} testID="real-claims-line">{claims.endsWith('.') ? claims : `${claims}.`}</AppText> : null;
  }
  return (
    <Surface>
      <View style={styles.row} testID="real-week" accessibilityRole="summary">
        <AppText style={styles.first}>{realWeekShort(caps.real_week)}</AppText>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel="How it works" hitSlop={8} testID="real-week-how">
          <AppText style={styles.link}>How it works</AppText>
        </Pressable>
      </View>
      <Sheet open={open} onClose={() => setOpen(false)} title="How the week works" testID="real-week-sheet">
        <View style={styles.box}>
          {realWeekLines(caps.real_week).map((line, i) => (
            <AppText key={i} style={styles.body}>{line}</AppText>
          ))}
        </View>
      </Sheet>
    </Surface>
  );
}

/** The data credit, once, at the bottom of a real league's page. */
export function SimRealCredit({ caps }: { caps: SimCaps }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!caps.real) return null;
  return <AppText style={styles.small} testID="real-attribution">{REAL_ATTRIBUTION}</AppText>;
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    box: { gap: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    first: { flex: 1, fontSize: FS.body, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    link: { fontSize: FS.caption, fontWeight: fontWeights.bold, color: colors.accent },
    body: { fontSize: FS.body, color: colors.textSecondary },
    small: { fontSize: FS.caption, color: colors.textSecondary },
  });
