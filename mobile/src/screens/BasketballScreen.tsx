import React, { useCallback, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';

import AppText from '../components/AppText';
import BasketballFirstRun from '../components/BasketballFirstRun';
import BasketballPickSheet from '../components/BasketballPickSheet';
import HoldWhileClosing from '../components/HoldWhileClosing';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import GlassCard from '../components/GlassCard';
import GridBackground from '../components/GridBackground';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import InjuryChip from '../components/InjuryChip';
import PlayerLine from '../components/PlayerLine';
import { Sheet } from '../components/Sheet';
import ShowExplanationsLink from '../components/ShowExplanationsLink';
import { SkeletonRows } from '../components/Skeleton';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { trackUse } from '../lib/analytics';
import { api } from '../lib/api';
import { basketballData, isBasketballUnavailable, type BasketballPick, type BasketballWeek } from '../lib/basketball';
import {
  BB_ACCENT,
  BB_COPY,
  BB_FIRST_RUN_KEY,
  bbActionMessage,
  bbCardView,
  bbHeadline,
  bbIntro,
  bbIsAdvanced,
  bbPickOutcome,
  bbReplacePick,
  bbScreen,
  bbWeekLabel,
  bbWeekScore,
  type BbCardView,
} from '../lib/basketballView';
import { BB_RECAP_COPY, bbWeekIsComplete } from '../lib/basketballRecap';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { useOrbClearance } from '../lib/orbLayout';
import { LOAD_LOADING, loadFailed, loadRetrying, loadSucceeded, type LoadState } from '../lib/loadState';
import { userStorage } from '../lib/userStorage';
import { FS, spacing, type ThemeColors } from '../theme';
import { LargeTitle } from '../components/TitleKit';

/** `null` data is the "not available" answer; a failed refresh keeps the week on screen (lib/loadState.ts). */
type Load = LoadState<BasketballWeek | null>;
type Styles = ReturnType<typeof createStyles>;

function PlayerCard({ card, pick, onOpen, styles, last }: { card: BbCardView; pick: BasketballPick; onOpen: (p: BasketballPick) => void; styles: Styles; last: boolean }) {
  return (
    <View style={[styles.card, !last && styles.cardDivider]} testID="basketball-card">
      <View style={styles.top}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <PlayerLine name={card.name} position={pick.pos} team={pick.team_id} />
        </View>
        {card.chip ? <InjuryChip chip={card.chip} /> : null}
      </View>
      {card.status ? (
        <AppText style={card.status.tone === 'ok' ? styles.statusOk : styles.statusWarn} testID="basketball-status">{card.status.text}</AppText>
      ) : null}
      {card.notice ? (
        <View style={styles.notice} testID="basketball-notice">
          <AppText style={styles.game}>{card.notice.title}</AppText>
          <AppText style={styles.reason}>{card.notice.body}</AppText>
        </View>
      ) : null}
      <View style={styles.pickRow}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText style={styles.game}>
            {card.headline}
            {card.sourceTag ? <AppText style={styles.tag}>{`  ${card.sourceTag}`}</AppText> : null}
          </AppText>
          {card.choices ? <AppText style={styles.choices}>{card.choices}</AppText> : null}
          {card.reason ? <AppText style={styles.reason}>{card.reason}</AppText> : null}
          {card.points ? <AppText style={card.pointsIsZero ? styles.pointsZero : styles.points}>{`${card.points} points`}</AppText> : null}
          {card.note ? <AppText style={styles.reason}>{card.note}</AppText> : null}
          {card.countdown ? <AppText style={styles.lock}>{card.countdown}</AppText> : null}
        </View>
        {card.canAct ? <Button label={card.action} variant="secondary" size="sm" accessibilityLabel={`${card.action}, ${card.name}`} onPress={() => onOpen(pick)} testID="basketball-change" /> : null}
      </View>
    </View>
  );
}

/** Basketball "My week": the per-player pick cards and the pick sheet. Twin of web components/BasketballContent.tsx. */
export default function BasketballScreen() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { level } = useExperienceLevel();
  const headerHeight = useHeaderHeight();
  const navigation = useNavigation<{ navigate: (name: 'BasketballRecap') => void }>();
  const orbClearance = useOrbClearance();
  const [load, setLoad] = useState<Load>(LOAD_LOADING);
  const [open, setOpen] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [firstRun, setFirstRun] = useState(false);
  const viewed = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const body = await api.basketball.getWeek();
      if (isBasketballUnavailable(body)) return setLoad(loadSucceeded(null));
      const week = basketballData(body);
      setLoad((cur) => (week ? loadSucceeded(week) : loadFailed(cur, BB_COPY.loadFailed)));
      if (week && !viewed.current) {
        viewed.current = true;
        trackUse('basketball', 'week_viewed');
        // First time here (never finished or skipped the cards): show them once the week is on screen.
        void userStorage.get(BB_FIRST_RUN_KEY).then((seen) => { if (seen !== '1') setFirstRun(true); }, () => undefined);
      }
    } catch {
      setLoad((cur) => loadFailed(cur, BB_COPY.loadFailed));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const run = useCallback(
    async (call: () => Promise<Parameters<typeof bbPickOutcome>[0]>, event: string) => {
      setBusy(true);
      setActionError('');
      try {
        const out = bbPickOutcome(await call());
        if ('pick' in out) {
          const next = out.pick;
          setLoad((cur) => (cur.status === 'ready' && cur.data ? loadSucceeded(bbReplacePick(cur.data, next)) : cur));
          trackUse('basketball', event);
          setOpen(null);
        } else {
          setActionError(out.message);
          void refresh();
        }
      } catch (e) {
        setActionError(bbActionMessage(e));
        void refresh();
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const finishFirstRun = useCallback(() => {
    setFirstRun(false);
    void userStorage.set(BB_FIRST_RUN_KEY, '1').catch(() => undefined);
  }, []);

  const shell = (children: React.ReactNode) => (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView
        {...FOOTER_SCROLL}
        contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.md, paddingBottom: orbClearance }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }} tintColor={colors.textSecondary} />}
      >
        {children}
      </ScrollView>
    </View>
  );

  if (load.status === 'loading') return shell(<SkeletonRows />);
  if (load.status === 'error') return shell(<ErrorState message={load.message} onRetry={() => { setLoad(LOAD_LOADING); void refresh(); }} />);
  if (!load.data) {
    // "Unavailable" is a stored answer; a later failed refresh keeps it but says the refresh failed, so offline never reads as unavailable alone.
    return shell(
      <>
        {load.refreshFailed ? <RefreshFailedStrip onRetry={() => { setLoad((cur) => loadRetrying(cur)); void refresh(); }} /> : null}
        <EmptyState icon="basketball-outline" title={BB_COPY.unavailableTitle} subtitle={BB_COPY.unavailableBody} />
      </>,
    );
  }

  const week = load.data;
  const retryRefresh = () => { setLoad((cur) => loadRetrying(cur)); void refresh(); };
  const screen = bbScreen(week);
  const openPick = open ? week.picks.find((p) => p.player_id === open) ?? null : null;
  const empty =
    screen === 'no_season'
      ? { title: BB_COPY.noSeasonTitle, body: BB_COPY.noSeasonBody }
      : screen === 'skip'
        ? { title: BB_COPY.skipTitle, body: BB_COPY.skipBody }
        : screen === 'empty'
          ? { title: BB_COPY.emptyTitle, body: BB_COPY.emptyBody }
          : null;

  return (
    <>
      {shell(
        <>
          <View style={styles.titleRow}>
            <LargeTitle>{BB_COPY.title}</LargeTitle>
            <Button label="How it works" variant="ghost" accessibilityLabel={BB_COPY.infoTitle} onPress={() => setInfo(true)} testID="basketball-info" />
          </View>
          {load.refreshFailed ? <RefreshFailedStrip onRetry={retryRefresh} /> : null}
          {empty ? (
            <EmptyState icon="basketball-outline" title={empty.title} subtitle={empty.body} />
          ) : (
            <>
              <GlassCard variant="primary" padding="lg" style={{ borderColor: BB_ACCENT.rim }}>
                <AppText style={styles.label}>{bbWeekLabel(week.period)}</AppText>
                <AppText style={styles.headline}>{bbHeadline(week.picks)}</AppText>
                <AppText style={styles.intro}>{bbIntro(level)}</AppText>
                {bbWeekScore(week, level) ? <AppText style={styles.points} testID="basketball-week-score">{bbWeekScore(week, level)}</AppText> : null}
              </GlassCard>
              {bbWeekIsComplete(week) && week.picks.some((p) => p.state === 'settled') ? (
                <Button label={BB_RECAP_COPY.entry} variant="secondary" onPress={() => navigation.navigate('BasketballRecap')} testID="basketball-recap-link" />
              ) : null}
              <GlassCard padding="sm">
                {week.picks.map((pick, index) => (
                  <PlayerCard
                    key={pick.player_id}
                    last={index === week.picks.length - 1}
                    pick={pick}
                    card={bbCardView(pick, level)}
                    styles={styles}
                    onOpen={(p) => {
                      setActionError('');
                      setOpen(p.player_id);
                    }}
                  />
                ))}
              </GlassCard>
              <GlassCard padding="md" style={{ gap: spacing.sm }} testID="basketball-rules">
                <AppText style={styles.label} accessibilityRole="header">{BB_COPY.rulesTitle}</AppText>
                {BB_COPY.rules.map((rule) => (
                  <View key={rule.title} style={styles.notice}>
                    <AppText style={styles.game}>{rule.title}</AppText>
                    <AppText style={styles.reason}>{rule.body}</AppText>
                  </View>
                ))}
              </GlassCard>
              {bbIsAdvanced(level) ? <ShowExplanationsLink /> : null}
            </>
          )}
        </>,
      )}
      <HoldWhileClosing>{firstRun && screen === 'list' ? <BasketballFirstRun onDone={finishFirstRun} /> : null}</HoldWhileClosing>
      {openPick ? (
        <BasketballPickSheet
          key={openPick.player_id}
          pick={openPick}
          busy={busy}
          error={actionError}
          onClose={() => setOpen(null)}
          onKeep={(id) => void run(() => api.basketball.keepPick(id), 'pick_kept')}
          onChoose={(id, game) => void run(() => api.basketball.changePick(id, game), 'pick_changed')}
        />
      ) : null}
      <Sheet open={info} onClose={() => setInfo(false)} title={BB_COPY.infoTitle}>
        <View style={{ gap: spacing.sm }}>
          {BB_COPY.infoLines.map((line) => (
            <AppText key={line} style={styles.intro}>{line}</AppText>
          ))}
        </View>
      </Sheet>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    content: { paddingHorizontal: spacing.md, gap: spacing.md },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    title: { fontSize: FS.headline, fontWeight: '700', color: colors.textPrimary },
    label: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    headline: { fontSize: FS.title, fontWeight: '700', color: colors.textPrimary },
    intro: { fontSize: FS.bodySm, color: colors.textSecondary },
    // One grouped surface (the picks card) with a divider between players: no card of its own per player, no box inside it (Magna Carta 12).
    card: { gap: spacing.md, paddingHorizontal: spacing.xs, paddingVertical: spacing.md },
    cardDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    name: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    meta: { fontSize: FS.caption, color: colors.textSecondary },
    pickRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md },
    game: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    tag: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
    choices: { fontSize: FS.caption, color: colors.textSecondary },
    reason: { fontSize: FS.bodySm, color: colors.textSecondary },
    points: { fontSize: FS.bodySm, fontWeight: '700', color: colors.money },
    pointsZero: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
    statusOk: { fontSize: FS.label, fontWeight: '700', color: colors.money },
    statusWarn: { fontSize: FS.label, fontWeight: '700', color: colors.warning },
    notice: { gap: spacing.xs },
    lock: { fontSize: FS.caption, fontWeight: '700', color: BB_ACCENT.accent, marginTop: spacing.xs },
  });
}
