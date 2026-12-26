import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { BasketballPrimaryButton } from './BasketballPickSheet';
import StoryCarousel, { type StoryPage } from './StoryCarousel';
import { useThemeMode } from '../context/ThemeModeContext';
import { BB_ACCENT, BB_COPY, BB_FIRST_RUN_DAYS, bbStepLabel } from '../lib/basketballView';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/** The week strip on step 1: seven days, the game that counts lit in orange, the other games a lighter dot. */
function WeekStrip({ styles }: { styles: ReturnType<typeof createStyles> }) {
  const { letters, counted, otherGames } = BB_FIRST_RUN_DAYS;
  return (
    <View style={styles.strip} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="basketball-week-strip">
      {letters.map((letter, i) => (
        <View key={i} style={[styles.day, i === counted && styles.dayCounted]}>
          <AppText style={[styles.dayLetter, i === counted && styles.dayLetterCounted]}>{letter}</AppText>
          <View style={[styles.dot, (otherGames as readonly number[]).includes(i) && styles.dotGame, i === counted && styles.dotCounted]} />
        </View>
      ))}
    </View>
  );
}

/**
 * First-run cards for basketball, on the shared StoryCarousel (swipe, tap the sides; the X skips). Twin of web-next's
 * components/BasketballFirstRun.tsx; every word is in lib/basketballView.ts.
 */
export default function BasketballFirstRun({ onDone }: { onDone: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const steps = BB_COPY.firstRunSteps;
  const pages: StoryPage[] = steps.map((step, i) => ({
    key: `step-${i + 1}`,
    label: bbStepLabel(i, steps.length),
    header: { eyebrow: bbStepLabel(i, steps.length), title: step.title },
    content: (
      <View style={styles.page}>
        {i === 0 ? <WeekStrip styles={styles} /> : null}
        <AppText style={styles.body}>{step.body}</AppText>
      </View>
    ),
    footer: i === steps.length - 1 ? <View style={styles.footRow}><BasketballPrimaryButton label={BB_COPY.firstRunDone} onPress={onDone} testID="basketball-first-run-done" /></View> : undefined,
  }));
  return <StoryCarousel title={BB_COPY.firstRunTitle} pages={pages} onClose={onDone} testID="basketball-first-run" accent={BB_ACCENT.accent} sentenceCase />;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    footRow: { flexDirection: 'row' },
    page: { gap: spacing.lg },
    body: { fontSize: FS.body, color: colors.textSecondary },
    strip: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xs },
    day: { width: 36, height: 56, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glassInset },
    dayCounted: { borderColor: BB_ACCENT.accent, backgroundColor: BB_ACCENT.soft },
    dayLetter: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    dayLetterCounted: { color: colors.textPrimary },
    dot: { width: 10, height: 10, borderRadius: radii.pill, backgroundColor: colors.border },
    dotGame: { backgroundColor: colors.textTertiary },
    dotCounted: { backgroundColor: BB_ACCENT.strong },
  });
}
