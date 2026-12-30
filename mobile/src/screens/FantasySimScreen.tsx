import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import AccentCard from '../components/AccentCard';
import AppText from '../components/AppText';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import GridBackground from '../components/GridBackground';
import PremiumLock from '../components/PremiumLock';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import SectionHeading from '../components/SectionHeading';
import LeagueTeamPicker from '../components/LeagueTeamPicker';
import { SkeletonCard } from '../components/Skeleton';
import ToneBadge from '../components/ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { useOrbClearance } from '../lib/orbLayout';
import { usePlanVersion } from '../lib/planChange';
import { userStorage } from '../lib/userStorage';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { usePullRefresh } from '../lib/usePullRefresh';
import {
  SIM_DISCLAIMER,
  SIM_GAME_CARD,
  SIM_LABEL,
  isSimOffError,
  simFactorImpact,
  simFactorIsGood,
  simFactorKindLabel,
  simFactorsIntro,
  simFormatCurrent,
  simFormatPercent,
  simGate,
  simHeadline,
  simNoteMessages,
  simOddsTone,
  simOrdinal,
  simReasonIsProblem,
  simReasonMessage,
  simReasonNeedsTeamPick,
  simScopeLine,
  simTeamChoiceKey,
  SIM_TEAM_PICK,
  simUnavailableCopy,
  type SimForecastResponse,
  type SimTone,
  type SimUnavailableCause,
  type SimUpsell,
} from '../lib/simPresentation';
import { spacing, type ThemeColors, FS } from '../theme';
import { TERMS } from '../lib/terms';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'FantasySim'>;

type Phase =
  | { kind: 'loading' }
  | { kind: 'unavailable'; cause: SimUnavailableCause }
  | { kind: 'premium'; upsell: SimUpsell | null }
  | { kind: 'notice'; message: string }
  | { kind: 'problem'; message: string }
  | { kind: 'pick' }
  | { kind: 'ready'; data: SimForecastResponse }
  | { kind: 'error'; message: string };

function errorText(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const e = error as { status?: number; code?: string; message?: string };
    if (e.status === 503 || e.code === 'server_busy') return 'The forecast is busy right now. Try again in a few seconds.';
    if (e.message) return e.message;
  }
  return fallback;
}

export default function FantasySimScreen({ route, navigation }: Props) {
  const { leagueId, leagueName } = route.params;
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  useScreenHeaderTitle(navigation, TERMS.seasonForecast, leagueName);

  const toneColor = useCallback(
    (tone: SimTone) => ({ success: colors.success, accent: colors.accent, warning: colors.warning, danger: colors.danger })[tone],
    [colors],
  );

  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState('');
  const [hasSavedPick, setHasSavedPick] = useState(false);
  // "Change team" opened the picker: no forecast read may run (and replace it) until a team is chosen.
  const [choosing, setChoosing] = useState(false);
  // The forecast on screen when "Change team" opened the picker, so Cancel can bring it straight back.
  const resumePhase = useRef<Phase | null>(null);
  const choiceKey = simTeamChoiceKey(leagueId);
  // A pull re-reads while the forecast stays on screen: `quiet` marks that read, `settle` ends the pull's spinner when it is done,
  // and a failed quiet read keeps the forecast with the small Retry strip instead of replacing it with an error.
  const quiet = useRef(false);
  const settle = useRef<(() => void) | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [pullFailed, setPullFailed] = useState(false);

  // A purchase made anywhere re-reads the forecast, so the Pro lock clears without leaving the screen.
  const planVersion = usePlanVersion();
  useEffect(() => {
    const done = () => {
      const end = settle.current;
      settle.current = null;
      end?.();
    };
    const quietRead = quiet.current && phaseRef.current.kind === 'ready';
    quiet.current = false;
    if (choosing) {
      // No read runs while a team is being picked, so a pull made now (or one the picker interrupted) ends here instead of spinning on.
      done();
      return undefined;
    }
    let cancelled = false;
    (async () => {
      const rosterId = picked || (await userStorage.get(choiceKey)) || '';
      if (cancelled) return;
      setHasSavedPick(Boolean(rosterId));
      return { rosterId, data: await (rosterId ? api.getSimForecast(leagueId, rosterId) : api.getSimForecast(leagueId)) };
    })()
      .then((result) => {
        if (cancelled || !result) return;
        setPullFailed(false);
        const { rosterId, data } = result;
        const gate = simGate(data);
        if (gate.kind === 'premium') return setPhase({ kind: 'premium', upsell: gate.upsell });
        if (gate.kind === 'unavailable') return setPhase({ kind: 'unavailable', cause: gate.cause });
        if (simReasonNeedsTeamPick(data.reason)) {
          if (rosterId) userStorage.remove(choiceKey).catch(() => {}); // a saved pick that no longer fits this league
          setPicked('');
          return setPhase({ kind: 'pick' });
        }
        if (data.reason || !data.forecast) {
          const message = simReasonMessage(data.reason) || 'We could not build your forecast. Try again.';
          return setPhase(simReasonIsProblem(data.reason) || !data.reason ? { kind: 'problem', message } : { kind: 'notice', message });
        }
        setPhase({ kind: 'ready', data });
      })
      .catch((error) => {
        if (cancelled) return;
        if (quietRead && !isSimOffError(error)) {
          setPullFailed(true);
          return;
        }
        if (isSimOffError(error)) setPhase({ kind: 'unavailable', cause: 'off' });
        else setPhase({ kind: 'error', message: errorText(error, 'Could not build your season forecast.') });
      })
      .finally(() => {
        // A read that was replaced by a newer one leaves the spinner to that one (the same `settle` ends it).
        if (!cancelled) done();
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, attempt, picked, choiceKey, choosing, planVersion]);

  const refresh = () => {
    setPhase({ kind: 'loading' });
    setAttempt((n) => n + 1);
  };
  const pull = usePullRefresh(
    () =>
      new Promise<void>((resolve) => {
        quiet.current = true;
        settle.current = resolve;
        setAttempt((n) => n + 1);
      }),
  );

  const shell = (children: React.ReactNode) => (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL} style={styles.container} refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.textSecondary} />} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}>
        {children}
      </ScrollView>
    </View>
  );

  const gameCard = (
    <AccentCard accent={colors.borderStrong}>
      <SectionHeading title={SIM_GAME_CARD.title} caption={SIM_GAME_CARD.body} />
      <Button label={SIM_GAME_CARD.action} variant="secondary" onPress={() => navigation.navigate('GmGame')} />
    </AccentCard>
  );

  if (phase.kind === 'loading') {
    return shell(
      <View style={styles.stack}>
        <AppText style={styles.label} accessibilityLiveRegion="polite">
          Playing out the rest of your season…
        </AppText>
        <SkeletonCard rows={4} />
        <SkeletonCard rows={2} />
        <SkeletonCard rows={4} />
      </View>,
    );
  }
  if (phase.kind === 'error') {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <GridBackground />
        <ErrorState title="Couldn't load your season forecast" message={phase.message} onRetry={refresh} />
      </View>
    );
  }
  if (phase.kind === 'premium') {
    return shell(
      <PremiumLock
        feature="fantasy_sim"
        leagueName={leagueName}
        title={phase.upsell?.title || 'See your season forecast'}
        description={
          phase.upsell?.body ||
          'Season Forecast is a Pro feature in your GM Plan: one tap shows your playoff odds, projected record and finish, title odds, and the moves and games that swing your season. Go Pro to unlock it.'
        }
      />,
    );
  }
  if (phase.kind === 'unavailable') {
    const copy = simUnavailableCopy();
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <GridBackground />
        <EmptyState icon="flask-outline" title={copy.title} subtitle={copy.subtitle} />
      </View>
    );
  }
  if (phase.kind === 'pick') {
    return shell(
      <View style={styles.stack}>
      <LeagueTeamPicker
        leagueId={leagueId}
        onPick={(rosterId) => {
          userStorage.set(choiceKey, rosterId).catch(() => {});
          resumePhase.current = null;
          setPhase({ kind: 'loading' });
          setPicked(rosterId);
          setChoosing(false);
        }}
      />
      {choosing && resumePhase.current ? (
        <Button
          label="Cancel"
          variant="ghost"
          onPress={() => {
            const back = resumePhase.current;
            resumePhase.current = null;
            setChoosing(false);
            if (back) setPhase(back);
          }}
        />
      ) : null}
      </View>,
    );
  }
  if (phase.kind === 'problem') {
    // A failure or an unresolved team: retry only, no promo under it.
    return shell(
      <View style={styles.stack}>
        <AppText style={[styles.help, { color: colors.warning }]} accessibilityRole="alert">
          {phase.message}
        </AppText>
        <Button label="Try again" variant="secondary" onPress={refresh} />
      </View>,
    );
  }
  if (phase.kind === 'notice') {
    return shell(
      <View style={styles.stack}>
        <AppText style={[styles.help, { color: colors.warning }]} accessibilityRole="alert">
          {phase.message}
        </AppText>
        <Button label="Try again" variant="secondary" onPress={refresh} />
        {gameCard}
      </View>,
    );
  }

  const { data } = phase;
  const forecast = data.forecast!;
  const tone = toneColor(simOddsTone(forecast.odds.playoffs));
  const noteLines = simNoteMessages(data.notes);
  const tiles: [string, string, string][] = [
    ['Playoff odds', simFormatPercent(forecast.odds.playoffs), `${forecast.odds.playoff_spots} teams make it`],
    ['Championship odds', simFormatPercent(forecast.odds.title), forecast.odds.eliminated ? 'Out of reach' : 'Win the title'],
    ['Projected record', forecast.record.projected, 'Median of the shared playoff-odds simulation'],
    ['Projected finish', simOrdinal(forecast.finish.median), `of ${forecast.finish.teams} teams`],
  ];

  return shell(
    <View style={styles.stack}>
      {pullFailed ? <RefreshFailedStrip onRetry={pull.onRefresh} /> : null}
      <View style={styles.stackTight} accessibilityRole="summary">
        <View style={styles.banner}>
          <ToneBadge label={SIM_LABEL} color={colors.accent} size="xs" />
          <AppText style={[styles.help, styles.flex, styles.bold]}>{simScopeLine(forecast, data.mode, data.as_of)}</AppText>
        </View>
        <AppText style={styles.help}>{SIM_DISCLAIMER}</AppText>
      </View>

      <View style={styles.hero}>
        <AppText style={styles.help}>{leagueName}</AppText>
        <AppText style={styles.title}>{forecast.team.name}</AppText>
        <AppText style={styles.help}>Now {simFormatCurrent(forecast.current)}</AppText>
        <AppText style={[styles.oddsText, { color: tone }]} accessibilityLabel={`Playoff odds ${simFormatPercent(forecast.odds.playoffs)}`}>
          {simFormatPercent(forecast.odds.playoffs)}
        </AppText>
        <AppText style={styles.label}>{simHeadline(forecast)}</AppText>
      </View>

      <View style={styles.grid}>
        {tiles.map(([label, value, sub]) => (
          <View key={label} style={styles.tile}>
            <AppText style={styles.help}>{label}</AppText>
            <AppText style={styles.title}>{value}</AppText>
            <AppText style={styles.help}>{sub}</AppText>
          </View>
        ))}
      </View>

      <SectionHeading title="What swings your season" caption={simFactorsIntro(forecast.swing_factors)} />
      {forecast.swing_factors.map((factor, index) => {
        const color = factor.small ? colors.borderStrong : simFactorIsGood(factor) ? colors.success : colors.warning;
        return (
          <AccentCard key={`${factor.kind}-${index}`} accent={color} compact>
            <View style={styles.row}>
              <ToneBadge label={simFactorKindLabel(factor.kind)} color={color} size="xs" />
              <AppText style={[styles.help, styles.bold, styles.flex]}>{simFactorImpact(factor)}</AppText>
            </View>
            <AppText style={styles.label}>{factor.title}</AppText>
            <AppText style={styles.help}>{factor.detail}</AppText>
          </AccentCard>
        );
      })}

      {gameCard}

      <Button label="Refresh forecast" variant="ghost" onPress={refresh} />
      {hasSavedPick ? (
        <Button
          label={SIM_TEAM_PICK.change}
          variant="ghost"
          onPress={() => {
            // The saved team stays until a new one is chosen (the picker writes it); Cancel keeps it.
            resumePhase.current = phase;
            setChoosing(true);
            setPhase({ kind: 'pick' });
          }}
        />
      ) : null}
      {noteLines.map((line) => (
        <AppText key={line} style={styles.help}>
          {line}
        </AppText>
      ))}
    </View>,
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    container: { flex: 1, backgroundColor: 'transparent' },
    content: { padding: spacing.lg, paddingBottom: spacing.xl * 4 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
    stack: { gap: spacing.md },
    stackTight: { gap: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    flex: { flex: 1, minWidth: 0 },
    banner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    bold: { fontWeight: '700' },
    label: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    help: { fontSize: FS.label, lineHeight: 19, color: colors.textSecondary },
    title: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    hero: { gap: spacing.xs },
    oddsText: { fontSize: FS.display, fontWeight: '800' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    tile: { flexBasis: '48%', flexGrow: 1, gap: spacing.xs, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  });
}
