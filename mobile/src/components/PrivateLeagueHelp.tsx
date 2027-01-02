import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  PRIVATE_LEAGUE_BODY,
  PRIVATE_LEAGUE_STEPS_LABEL,
  PRIVATE_LEAGUE_TITLE,
  PRIVATE_LEAGUE_TRY_AGAIN,
  PRIVATE_LEAGUE_USE_SLEEPER,
} from '../lib/privateLeagueHelp';
import { SAMPLE_TRY_LABEL } from '../lib/sampleLeague';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * A private ESPN, Fleaflicker or MFL league that could not be read. The first things offered work on a phone right away (a
 * sample league, or Sleeper); the technical steps stay one tap below, collapsed (`children`). Web twin:
 * web-next/src/components/PrivateLeagueHelp.tsx. Words: lib/privateLeagueHelp.ts.
 */
export default function PrivateLeagueHelp({
  onTrySample,
  onUseSleeper,
  onTryAgain,
  tryAgainDisabled = false,
  stepsOpen = false,
  children,
}: {
  onTrySample?: () => void;
  onUseSleeper?: () => void;
  onTryAgain?: () => void;
  tryAgainDisabled?: boolean;
  /** Open the steps at once (a saved login that was refused needs its form in view). */
  stepsOpen?: boolean;
  /** The existing technical steps or login form, kept whole. */
  children?: ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(stepsOpen);
  return (
    <GlassCard style={styles.card}>
      <View accessibilityRole="alert" testID="private-league-help" style={styles.body}>
        <AppText style={styles.title}>{PRIVATE_LEAGUE_TITLE}</AppText>
        <AppText style={styles.message}>{PRIVATE_LEAGUE_BODY}</AppText>
      </View>
      <View style={styles.actions}>
        {onTrySample ? <Button label={SAMPLE_TRY_LABEL} onPress={onTrySample} testID="private-league-sample" /> : null}
        {onUseSleeper ? <Button label={PRIVATE_LEAGUE_USE_SLEEPER} variant="secondary" onPress={onUseSleeper} testID="use-sleeper-instead" /> : null}
        {onTryAgain ? <Button label={PRIVATE_LEAGUE_TRY_AGAIN} variant="ghost" size="sm" onPress={onTryAgain} disabled={tryAgainDisabled} /> : null}
        {children ? (
          <Button
            label={PRIVATE_LEAGUE_STEPS_LABEL}
            variant="ghost"
            size="sm"
            onPress={() => setOpen((value) => !value)}
            testID="private-league-steps-toggle"
          />
        ) : null}
      </View>
      {children && open ? (
        <View style={styles.steps} testID="private-league-steps">
          {children}
        </View>
      ) : null}
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { alignSelf: 'stretch', paddingVertical: spacing.lg },
    body: { minWidth: 0, alignItems: 'flex-start', gap: spacing.xs },
    title: { fontSize: FS.titleSm, lineHeight: 22, fontWeight: '700', color: colors.textPrimary },
    message: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    actions: { gap: spacing.sm, marginTop: spacing.md, alignItems: 'stretch' },
    steps: { gap: spacing.sm, marginTop: spacing.sm },
  });
}
