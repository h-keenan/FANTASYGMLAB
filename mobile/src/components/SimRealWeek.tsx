import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Surface from './GlassCard';
import { useThemeMode } from '../context/ThemeModeContext';
import { REAL_ATTRIBUTION, realWeekLines } from '../lib/simReal';
import type { SimCaps } from '../lib/simSource';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/**
 * Where a real NFL league's week stands, in plain words: kickoff and lock, when claims run and the week settles, why it is waiting, and that
 * points come after games finish (no live play-by-play). Real leagues only. Web twin: web-next/src/components/SimRealWeek.tsx.
 */
export function SimRealWeekNote({ caps }: { caps: SimCaps }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!caps.real) return null;
  const lines = realWeekLines(caps.real_week);
  return (
    <Surface>
      <View style={styles.box} testID="real-week" accessibilityRole="summary">
        {lines.map((line, i) => (
          <AppText key={i} style={i === 0 ? styles.first : styles.body}>{line}</AppText>
        ))}
        <AppText style={styles.small} testID="real-attribution">{REAL_ATTRIBUTION}</AppText>
      </View>
    </Surface>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    box: { gap: spacing.xs },
    first: { fontSize: FS.body, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    body: { fontSize: FS.body, color: colors.textSecondary },
    small: { fontSize: FS.caption, color: colors.textSecondary },
  });
