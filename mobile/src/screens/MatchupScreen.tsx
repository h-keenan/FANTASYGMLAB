import { importedPlatformLabel, leagueServes, leaguePlatformName } from '../lib/leaguePlatform';
import NotReadyState from '../components/NotReadyState';
import { LEAGUE_DELETED_MESSAGE, LEAGUE_DELETED_REASON } from '../lib/notReadyMessages';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { matchupReasonMessage } from '../lib/notReadyPages';
import { matchupNoDataMessage } from '../lib/notReadyCopy';
import { useValuationLens } from '../context/ValuationLensContext';
import { CaveatChip, WeatherNoteLine } from '../components/CaveatChip';
import { edgeCountsLine, imputedCaveat, lineupBasisLine, weatherNote } from '../lib/computedSurface';
import { AppState, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import TeamNameLink from '../components/TeamNameLink';
import { ExpandChevron } from '../components/ExpandHeader';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import FreshnessLabel from '../components/FreshnessLabel';
import TickNumber from '../components/TickNumber';
import { HeroEnter } from '../components/Enter';
import PageStatusLine from '../components/PageStatusLine';
import ErrorState from '../components/ErrorState';
import { useFocusEffect, useIsFocused, useScrollToTop } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import Button from '../components/Button';
import InfoMark from '../components/InfoMark';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import EmptyState from '../components/EmptyState';
import PageFamilyTabs from '../components/PageFamilyTabs';
import { SkeletonPage } from '../components/Skeleton';
import { PlannerBar, SwapSheet, useLineupPlanner } from '../components/MatchupPlanner';
import GuillotineCard from '../components/GuillotineCard';
import GridBackground from '../components/GridBackground';
import { ComparisonHeader, SlotList } from '../components/MatchupLineup';
import { PlayerCard } from '../components/PlayerCardKit';
import { shouldRefetchOnFocus } from '../lib/focusRefetch';
import { usePullRefresh } from '../lib/usePullRefresh';
import { feedKey, liveFeedStore } from '../lib/liveFeed';
import { playerCardFromStarter } from '../lib/playerCard';
import PositionBadge from '../components/PositionBadge';
import FilterDropdownButton from '../components/FilterDropdownButton';
import DashboardStatRow from '../components/DashboardStatRow';
import CompactModule from '../components/CompactModule';
import AfterFirstPaint from '../components/AfterFirstPaint';
import { MatchupHeroCard, type MatchupLiveSections } from '../components/MatchupModule';
import { liveGamesFromStarters, mergeLivePlays } from '../lib/matchupLive';
import { playersLeftFromMatchup } from '../lib/matchupPlayersLeft';
import type { MatchupSwingPlayer } from '../lib/matchupModules';
import { bandColor } from '../lib/verdictToneTheme';
import { edgeChips, insightsParts, insightsValue, lineupParts, lineupValue, matchupCardModel, matchupSwingPlayers, movesParts, movesValue, swingInputsFromMatchup, teamsValuesParts, teamsValuesValue } from '../lib/matchupModules';
import RangeCompare from '../components/RangeCompare';
import WeatherReasonChip from '../components/WeatherReasonChip';
import { RANGE_CAPTION, leanLabel, rangeDisplayRows } from '../lib/startSitRange';
import NextSteps from '../components/NextSteps';
import SegmentedControl from '../components/SegmentedControl';
import Tag from '../components/Tag';
import { LargeTitle } from '../components/TitleKit';
import { BestSwapCard, MatchupSummaryHero } from '../components/MatchupSummary';
import { LINEUP_VIEW_OPTIONS, MATCHUP_COPY, bestSwapOf, matchupHeroView, matchupSwapView, matchupWeekTag, resolveLineupView, type MatchupTab } from '../lib/matchupView';
import ValuesCredit from '../components/ValuesCredit';
import {
  type MatchupStarter,
  type MatchupRealStarter,
  api,
  type MatchupPositionEdge,
  type MatchupResponse,
  type MatchupSide,
  type MatchupSuggestedMove,
} from '../lib/api';
import {
  edgeExplanation,
  formatSeasonValue,
  formatSigned,
  hasKickedOff,
  lineupComparisonRows,
  lineupTotals,
  matchupActionLabel,
  matchupNextAction,
  matchupVerdict,
  moveOverParts,
  moveSlotLabel,
  recordLabel,
  winProbabilityNote,
  winProbabilityUnavailableMessage,
  type LineupPlayer,
  type VerdictTone,
} from '../lib/matchupPresentation';
import { compareLineupSlots, type SlotSortMode } from '../lib/lineupSlots';
import { parseMatchupPlan } from '../lib/todayView';
import { emptySlotsOf, plannerBase, plannerOpponentPlayers, slotIndexFor, winPercent } from '../lib/matchupPlanner';
import { useOrbClearance } from '../lib/orbLayout';
import { queryKeys } from '../lib/queryKeys';
import { dataAgeSeconds, freshnessLabel, nextPollDelayMs } from '../lib/liveScores';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { toUserErrorMessage } from '../lib/errorMessages';
import { matchupByeMessage } from '../lib/playoffBracket';
import { useThemeMode } from '../context/ThemeModeContext';
import { LINK_HIT_SLOP, radii, spacing, type ThemeColors, FS } from '../theme';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'Matchup'>;

/**
 * Weekly Matchup, laid out to the owner's concept (2026-10-21): header with
 * week + LIVE, scoreboard, Matchup Insights, Lineup Comparison with
 * Suggested | Actual tabs, Suggested Moves. Every number comes from
 * GET .../leagues/{id}/matchup (the same payload the web page reads); the
 * helpers in lib/matchupPresentation only format it. FantasyDesk can't set
 * a Sleeper lineup, so Suggested is a planner. "Plan lineup" turns the
 * user's own column into a swap planner (components/MatchupPlanner.tsx);
 * every number for an edited lineup comes from POST .../matchup/what-if.
 */

// Reasons that are specific to the matchup read; the link, empty roster and no player data reasons come from lib/notReadyMessages.ts.
const matchupOnlyMessages = (platform: string): Record<string, string> => ({
  no_current_week: "This league hasn't started a week yet.",
  no_matchup_data: matchupNoDataMessage(platform),
  roster_not_in_matchups: "Your roster isn't in this week's matchup list.",
  bye_week: "You're not paired against anyone this week.",
  opponent_roster_missing: "Couldn't load your opponent's roster right now. Try again in a bit.",
});

const MOVES_PREVIEW_COUNT = 3;

type LineupView = 'suggested' | 'actual';

function toRankedPlayer(player: LineupPlayer) {
  return {
    player_id: player.player_id,
    name: player.name,
    position: player.position,
    team: player.team,
    age: player.age,
    status: player.status,
    injury_status: player.injury_status,
    tier: player.tier,
    score: player.score,
    overall_rank: null,
    position_rank: null,
    rank_unavailable_reason: null,
    opportunity_label: player.opportunity_label ?? null,
  };
}

function signedTone(value: number | null | undefined): VerdictTone {
  if (value == null || Math.abs(value) < 0.05) return 'neutral';
  return value > 0 ? 'positive' : 'risk';
}

function toneColor(colors: ThemeColors, tone: VerdictTone): string {
  // A down move is muted with an arrow, never red (verdictTone.ts).
  return tone === 'positive' ? bandColor(colors, 'good') : colors.textTertiary;
}

export default function MatchupScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagueId, leagueName } = route.params;
  const queryClient = useQueryClient();
  const isRestoringCache = useIsRestoring();
  // The league's valuation lens: every read here sends it and carries it in its cache key, and none starts until it is known (no Dynasty flash in a redraft league).
  const { lens, lensReady } = useValuationLens(leagueId);
  const isRestoring = isRestoringCache || !lensReady;
  // Shares its cache entry with DashboardScreen's own matchup fetch.
  // Live scores: while the server says games are live (`live`/`poll_after_seconds`) and
  // this screen is focused + the app foregrounded, refetch every 30-60 s (React Query also
  // pauses while offline). Errors back off exponentially (lib/liveScores). The persisted
  // cache paints first, then staleTime 0 while live forces the revalidation.
  const isFocused = useIsFocused();
  const scrollRef = useRef<ScrollView>(null);
  // Matchup is a kept-alive tab root: tapping its tab again scrolls to the top (the tab's stack pops to this page first).
  useScrollToTop(scrollRef);
  const lineupY = useRef(0);
  const failures = useRef(0);
  const retryAfter = useRef<number | undefined>(undefined);
  const matchupQuery = useQuery({
    queryKey: queryKeys.matchup(leagueId, lens),
    queryFn: async () => {
      try {
        const result = await api.getLeagueMatchup(leagueId, { lens });
        // Derive Live feed events from consecutive polls (in-memory, per matchup).
        liveFeedStore.ingest(feedKey(leagueId, result.week), result, Date.now());
        failures.current = 0;
        retryAfter.current = undefined;
        return result;
      } catch (err) {
        failures.current += 1;
        retryAfter.current = (err as { retryAfterSeconds?: number } | null)?.retryAfterSeconds;
        throw err;
      }
    },
    enabled: !isRestoring,
    staleTime: (query) => (query.state.data?.live ? 0 : 30_000),
    refetchInterval: (query) =>
      query.state.data?.live === true && isFocused && AppState.currentState === 'active'
        ? nextPollDelayMs(query.state.data.poll_after_seconds, failures.current, retryAfter.current)
        : false,
    refetchIntervalInBackground: false,
  });
  const pull = usePullRefresh(() => Promise.all([matchupQuery.refetch(), guillotineAsked ? guillotineQuery.refetch() : null]));
  const [nowMs, setNowMs] = useState(() => Date.now());
  // The tab stays mounted while another tab is open: a hidden Matchup keeps no clock and no foreground refetch (the focus effect below
  // refreshes it when it comes back).
  useEffect(() => {
    if (!isFocused) return undefined;
    setNowMs(Date.now());
    const tick = setInterval(() => setNowMs(Date.now()), 5000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void queryClient.invalidateQueries({ queryKey: queryKeys.matchup(leagueId, lens) });
    });
    return () => {
      clearInterval(tick);
      sub.remove();
    };
  }, [queryClient, leagueId, lens, isFocused]);
  // An imported league has no guillotine format to ask about (its platform answers no such route): the read is skipped, not tried.
  const guillotineAsked = leagueServes(leagueId, '/guillotine');
  const guillotineQuery = useQuery({
    queryKey: queryKeys.guillotine(leagueId, lens),
    queryFn: () => api.getLeagueGuillotine(leagueId, { lens }),
    enabled: !isRestoring && guillotineAsked,
  });
  const guillotine = guillotineQuery.data?.is_guillotine ? guillotineQuery.data : null;
  const matchup: MatchupResponse | null = matchupQuery.data ?? null;
  const loading = isRestoring || matchupQuery.isPending;
  const error =
    matchupQuery.isError && !matchup
      ? toUserErrorMessage(matchupQuery.error, 'Failed to load this week’s matchup.')
      : null;
  const [view, setView] = useState<LineupView | null>(null);
  const [tab, setTab] = useState<MatchupTab>('compare');
  const planner = useLineupPlanner(leagueId, lens, matchupQuery.data ?? ({ best_ball: true } as MatchupResponse));
  const edited = planner.plan?.result;
  // Today's "Swap" / "Fix all" open this screen with the planner already on that move (route params plan/out/in). The tab stays mounted,
  // so a later open with new params must apply too: each params object is handled once, as soon as the matchup is ready.
  const handledParams = useRef<object | null>(null);
  const routeParams = route.params;
  useEffect(() => {
    if (handledParams.current === routeParams) return;
    const planRequest = parseMatchupPlan({ plan: routeParams.plan, out: routeParams.out, in: routeParams.in });
    if (!planRequest) {
      handledParams.current = routeParams;
      return;
    }
    if (!matchup || !matchup.ok || !matchup.my_team) return;
    handledParams.current = routeParams;
    const source = planRequest.kind === 'swap' && matchup.my_team.has_live_data ? 'actual' : 'suggested';
    setTab('compare');
    setView(source);
    planner.start(source, planRequest.kind === 'swap' && source === 'actual' ? { out: planRequest.out, in: planRequest.in } : undefined);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [routeParams, matchup, planner]);

  useScreenHeaderTitle(navigation, 'Matchup', leagueName);

  useFocusEffect(
    useCallback(() => {
      // Only what is past its freshness window (30 s, none while live), invalidated, or failed: a plain invalidate refired the read on every tab return.
      if (!lensReady) return;
      const queryKey = queryKeys.matchup(leagueId, lens);
      const live = queryClient.getQueryData<{ live?: boolean }>(queryKey)?.live === true;
      if (shouldRefetchOnFocus(queryClient.getQueryState(queryKey), Date.now(), live ? 0 : 30_000)) {
        void queryClient.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false });
      }
    }, [queryClient, leagueId, lens, lensReady]),
  );

  if (loading) {
    return <SkeletonPage label="Matchup" layout="detail" family="team" topInset={headerHeight} />;
  }

  if (error) {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <ErrorState title="Couldn't load your matchup" message={error} onRetry={() => void matchupQuery.refetch()} />
      </View>
    );
  }

  if (guillotine) {
    // Guillotine leagues have no head-to-head: survival replaces win probability.
    return (
      <View style={styles.root}>
        <GridBackground />
        <ScrollView {...FOOTER_SCROLL}
          ref={scrollRef}
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}
          refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
        >
        <PageFamilyTabs family="team" active="matchup" leagueId={leagueId} leagueName={leagueName} padded={false} />
          <PageStatusLine context={guillotine.week != null ? <AppText style={styles.weekLabel}>Week {guillotine.week}</AppText> : null} testID="matchup-status-line" />
          <GuillotineCard data={guillotine} />
        </ScrollView>
      </View>
    );
  }

  if (!matchup || !matchup.my_team || !matchup.opponent || !matchup.comparison) {
    // A guillotine league has no head-to-head, so this empty state is only true once the guillotine read has said it is not one.
    if (guillotineAsked && guillotineQuery.isPending) return <SkeletonPage label="Matchup" layout="detail" family="team" topInset={headerHeight} />;
    const reason = matchup?.reason ?? '';
    const next = matchupNextAction(reason);
    const onNext = () => {
      if (next.action === 'retry') void matchupQuery.refetch();
      else if (next.action === 'connect') navigation.navigate('Home', { openAddLeague: true });
      else navigation.navigate('Dashboard', { leagueId, leagueName });
    };
    if (reason === LEAGUE_DELETED_REASON) {
      return (
        <View style={[styles.center, { paddingTop: headerHeight }]}>
          <NotReadyState reason={reason} message={LEAGUE_DELETED_MESSAGE} onRetry={() => void matchupQuery.refetch()} />
        </View>
      );
    }
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <EmptyState
          icon="calendar-outline"
          title={
            reason === 'bye_week'
              ? matchupByeMessage(matchup?.playoff_bracket)
              : (matchupReasonMessage(reason, importedPlatformLabel(leagueId)) ?? matchupOnlyMessages(leaguePlatformName(leagueId))[reason] ?? "Couldn't build this week's matchup for this league yet.")
          }
          subtitle={next.subtitle}
          actionLabel={matchupActionLabel(next.action)}
          onPressAction={onNext}
        />
      </View>
    );
  }

  const mine = matchup.my_team;
  const opponent = matchup.opponent;
  const bestBall = matchup.best_ball === true;
  const activeView: LineupView = bestBall ? 'actual' : resolveLineupView(view, Boolean(mine.has_live_data));
  // While planning, the scoreboard and position edges show the edited
  // lineup (the API's numbers); everything else stays the real matchup.
  const shown: MatchupResponse = edited?.win_probability
    ? {
        ...matchup,
        win_probability: edited.win_probability,
        position_edges: { actual: edited.position_edges ?? null, suggested: edited.position_edges ?? [] },
      }
    : matchup;
  const openPlayer = (player: LineupPlayer) =>
    openQuickView(toRankedPlayer(player), { leagueId, leagueName });
  const bestMove = bestBall ? null : bestSwapOf(matchup.suggested_moves);
  const facts = scoreboardFacts(shown);
  const heroView = matchupHeroView({
    myProjected: facts.myProjected,
    opponentProjected: facts.opponentProjected,
    winProbability: facts.myPct != null ? facts.myPct / 100 : null,
    gameState: matchup.game_state,
    bestGain: bestMove?.gain ?? null,
  });
  const openMovePlayer = (p: { player_id: string | null; name: string | null; position: string | null; team: string | null; tier: string | null }) => {
    if (!p.player_id) return;
    openQuickView(
      { player_id: p.player_id, name: p.name ?? 'Player', position: p.position, team: p.team, age: null, status: null, injury_status: null, tier: p.tier, score: null, overall_rank: null, position_rank: null, rank_unavailable_reason: null, opportunity_label: null },
      { leagueId, leagueName },
    );
  };
  // "Plan this swap": the same planner Today's Swap opens (a single swap on the real lineup, else the suggested one).
  const planBestSwap = () => {
    if (!bestMove) return;
    const source: LineupView = mine.has_live_data ? 'actual' : 'suggested';
    if (bestBall || plannerBase(matchup, source) == null) {
      setTab('moves');
      return;
    }
    setView(source);
    planner.start(source, source === 'actual' && bestMove.over?.player_id && bestMove.start.player_id ? { out: bestMove.over.player_id, in: bestMove.start.player_id } : undefined);
    scrollRef.current?.scrollTo({ y: Math.max(0, lineupY.current - headerHeight), animated: true });
  };

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL}
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}
        refreshControl={
          <RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />
        }
      >
        <PageFamilyTabs family="team" active="matchup" leagueId={leagueId} leagueName={leagueName} padded={false} />
        {matchupQuery.isRefetchError ? <RefreshFailedStrip onRetry={pull.onRefresh} /> : null}
        {matchup.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={matchup.sleeper_data_as_of} /> : null}
        <View style={styles.titleRow} testID="matchup-title-row">
          <LargeTitle>{MATCHUP_COPY.title}</LargeTitle>
          <View style={styles.titleTags}>
            {matchup.game_state === 'live' ? (
              <View accessibilityLabel="Games in progress">
                <Tag label={MATCHUP_COPY.live} tone="positive" />
              </View>
            ) : null}
            {matchupWeekTag(matchup.week) ? <Tag label={matchupWeekTag(matchup.week)!} tone="accent" /> : null}
          </View>
        </View>
        {hasKickedOff(matchup) ? (
        <HeroEnter scope="matchup-live">
        <MatchupHero
          matchup={shown}
          leagueId={leagueId}
          ageSeconds={matchup.as_of_age_seconds != null ? dataAgeSeconds(matchup.as_of_age_seconds, matchupQuery.dataUpdatedAt, nowMs) : null}
          mine={mine}
          opponent={opponent}
          onOpenPlayer={(p) => {
            if (!p.playerId) return;
            openQuickView(
              { player_id: p.playerId, name: p.name, position: p.position, team: p.team, age: null, status: null, injury_status: null, tier: p.tier, score: null, overall_rank: null, position_rank: null, rank_unavailable_reason: null, opportunity_label: null },
              { leagueId, leagueName },
            );
          }}
          onOpenLineup={() => scrollRef.current?.scrollTo({ y: Math.max(0, lineupY.current - headerHeight), animated: true })}
        />
        </HeroEnter>
        ) : (
          <>
            <MatchupSummaryHero hero={heroView} mine={mine} opponent={opponent} leagueId={leagueId} leagueName={leagueName} />
            {heroView.barPercent == null ? (
              <AppText style={styles.oddsUnavailable}>{winProbabilityUnavailableMessage(shown)}</AppText>
            ) : imputedCaveat(shown.win_probability) ? (
              <CaveatChip label={imputedCaveat(shown.win_probability)!.label} note={imputedCaveat(shown.win_probability)!.note} testID="imputed-caveat" />
            ) : winProbabilityNote(shown) ? (
              <AppText style={styles.oddsUnavailable}>{winProbabilityNote(shown)}</AppText>
            ) : null}
          </>
        )}
        <SegmentedControl<MatchupTab>
          testID="matchup-tabs"
          options={[
            { key: 'compare', label: MATCHUP_COPY.compare },
            { key: 'moves', label: MATCHUP_COPY.moves },
            { key: 'teams', label: MATCHUP_COPY.teams },
          ]}
          active={tab}
          onChange={setTab}
        />
        {tab === 'compare' ? (
          <>
        {matchup.unmapped_players && matchup.unmapped_players.length > 0 ? (
          <AppText style={{ color: colors.textSecondary, fontSize: FS.label }}>
            {`Not matched to a FantasyDesk player, so left out of the lineups and win odds: ${matchup.unmapped_players
              .map((p) => `${p.name} (${p.fantasy_team})`)
              .join(', ')}.`}
          </AppText>
        ) : null}
        {bestMove ? (
          <BestSwapCard
            swap={matchupSwapView(bestMove, moveSlotLabel(bestMove, mine.real_starters ?? []))}
            moveCount={matchup.suggested_moves?.length ?? 0}
            onPlan={planBestSwap}
            onAllMoves={() => setTab('moves')}
            onOpenPlayer={openMovePlayer}
            range={
              <RangeCompare
                rows={rangeDisplayRows(
                  [
                    { key: 'start', label: 'Start', range: bestMove.range?.start ?? null },
                    { key: 'over', label: 'Over', range: bestMove.range?.over ?? null },
                  ],
                  bestMove.range?.lean?.favors ?? null,
                )}
                lean={bestMove.range?.lean ?? null}
                hideCaption
              />
            }
          />
        ) : null}
        {/* The lineup table and insights are the bulk of this page's first render: they mount after the page has painted and slid in (components/AfterFirstPaint). */}
        <AfterFirstPaint stage={1} minHeight={520}>
        <View onLayout={(e) => { lineupY.current = e.nativeEvent.layout.y; }}>
        <LineupComparison
          matchup={matchup}
          view={activeView}
          onViewChange={setView}
          onPressPlayer={openPlayer}
          leagueId={leagueId}
          planner={planner}
          ageSeconds={matchup.as_of_age_seconds != null ? dataAgeSeconds(matchup.as_of_age_seconds, matchupQuery.dataUpdatedAt, nowMs) : null}
        />
        </View>
        <Insights matchup={shown} platform={leaguePlatformName(leagueId)} />
        </AfterFirstPaint>
          </>
        ) : null}
        {planner.sheet && planner.plan ? (
          <SwapSheet
            sheet={planner.sheet}
            slot={planner.plan.slots[planner.sheet.index]?.slot ?? ''}
            onPick={planner.pick}
            onClose={planner.closeSheet}
            onRetry={() => void planner.openSlot(planner.sheet!.index)}
            leagueId={leagueId}
            leagueName={leagueName}
          />
        ) : null}
        {tab === 'teams' ? <TeamsValues matchup={shown} mine={mine} opponent={opponent} leagueId={leagueId} leagueName={leagueName} /> : null}
        {tab !== 'moves' ? null : bestBall ? (
          // Best ball: Sleeper sets both lineups from the highest weekly
          // scorers, so there is no suggested lineup or start/sit call.
          <AppText style={styles.bestBallNote}>{matchup.lineup_advice_message}</AppText>
        ) : (
          <SuggestedMoves matchup={matchup} leagueId={leagueId} leagueName={leagueName} />
        )}
        <AfterFirstPaint stage={2}>
        <PageStatusLine
          context={
            null
          }
          freshness={
            matchup.as_of_age_seconds != null
              ? freshnessLabel(dataAgeSeconds(matchup.as_of_age_seconds, matchupQuery.dataUpdatedAt, nowMs))
              : null
          }
          onRefresh={() => void matchupQuery.refetch()}
          refreshing={matchupQuery.isFetching}
          refreshLabel="Refresh live scores"
          testID="matchup-status-line"
        />
        <NextSteps title="Fix a weak spot" steps={['waivers', 'trade-hub', 'my-team']} leagueId={leagueId} leagueName={leagueName} />
        <ValuesCredit />
        </AfterFirstPaint>
      </ScrollView>
    </View>
  );
}

function ScoreSide({
  side,
  accent,
  score,
  projected,
  kickedOff,
  leagueId,
  leagueName,
}: {
  side: MatchupSide;
  accent: string;
  /** Both teams' avatar + name open the shared team sheet (TeamNameLink). */
  leagueId: string;
  leagueName: string;
  score: number | null;
  projected: number | null;
  kickedOff: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Pre-kickoff, Sleeper's 0.0 isn't a score yet: the projection leads.
  const live = kickedOff && score != null;
  const headline = live ? score : projected;
  const caption = live ? (projected != null ? <TickNumber value={projected} format={(n) => `Proj ${n.toFixed(1)}`} /> : null) : 'Projected';
  return (
    <View style={styles.scoreSide}>
      <TeamNameLink
        leagueId={leagueId}
        leagueName={leagueName}
        rosterId={side.roster_id}
        name={side.team_name}
        ownerName={side.owner_name}
        avatarId={side.avatar_url}
        showAvatar
        avatarSize={56}
        avatarStyle={StyleSheet.flatten([styles.scoreAvatar, { borderColor: accent }])}
        vertical
        textStyle={[styles.scoreTeam, { textDecorationLine: 'underline' }]}
      />
      <AppText style={styles.scoreRecord}>{recordLabel(side)}</AppText>
      <TickNumber value={headline} variant="roll" countKey={`matchup-${side.roster_id}`} style={styles.scoreValue} />
      {caption ? <AppText style={styles.scoreCaption}>{caption}</AppText> : null}
    </View>
  );
}

function scoreboardFacts(matchup: MatchupResponse) {
  const odds = matchup.win_probability;
  const hasOdds = odds?.available === true && odds.probability != null;
  const myPct = hasOdds ? Math.round(odds!.probability! * 100) : null;
  const myProjected = hasOdds ? (odds!.my_projected_total ?? null) : null;
  const opponentProjected = hasOdds ? (odds!.opponent_projected_total ?? null) : null;
  const margin = myProjected != null && opponentProjected != null ? myProjected - opponentProjected : null;
  return { hasOdds, myPct, myProjected, opponentProjected, margin };
}

/**
 * Hero (V1, mirrors web MatchupHero): week + live state, win chance, both scores, the win bar, projection / players left,
 * and the swing player on each side (widest projection range still to play) with their avatars. "Open lineup" scrolls to
 * the lineup comparison.
 */
const EMPTY_FEED: ReturnType<typeof liveFeedStore.events> = [];

function MatchupHero({
  matchup,
  mine,
  opponent,
  onOpenPlayer,
  onOpenLineup,
  leagueId,
  ageSeconds,
}: {
  leagueId?: string | null;
  ageSeconds?: number | null;
  matchup: MatchupResponse;
  mine: MatchupSide;
  opponent: MatchupSide;
  onOpenPlayer: (player: MatchupSwingPlayer) => void;
  onOpenLineup: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { myPct, myProjected, opponentProjected } = scoreboardFacts(matchup);
  const { inputs: swingInputs, playersLeft } = swingInputsFromMatchup(mine, opponent);
  const model = matchupCardModel({
    week: matchup.week,
    live: matchup.game_state === 'live',
    final: matchup.game_state === 'final',
    myName: 'You',
    opponentName: opponent.team_name,
    myScore: mine.has_live_data ? mine.real_points : null,
    opponentScore: opponent.has_live_data ? opponent.real_points : null,
    myProjected,
    opponentProjected,
    winPercent: myPct,
    kickedOff: hasKickedOff(matchup),
    playersLeft: hasKickedOff(matchup) ? playersLeft : null,
    swing: matchupSwingPlayers(swingInputs, opponent.team_name),
    omitWeek: true,
  });
  const feedEvents = useSyncExternalStore(
    liveFeedStore.subscribe,
    () => (leagueId ? liveFeedStore.events(feedKey(leagueId, matchup.week)) : EMPTY_FEED),
    () => EMPTY_FEED,
  );
  const live = matchup.game_state === 'live';
  const liveSections: MatchupLiveSections | undefined = hasKickedOff(matchup)
    ? {
        live,
        games: liveGamesFromStarters([...(mine.real_starters ?? []), ...(opponent.real_starters ?? [])]),
        plays: live || matchup.big_plays?.length ? mergeLivePlays(matchup.big_plays, feedEvents) : [],
        ageSeconds: ageSeconds ?? null,
        projectedLine: null,
        playersLeft: hasKickedOff(matchup) ? playersLeft : null,
        left: playersLeftFromMatchup(mine, opponent),
        projected: myProjected != null && opponentProjected != null ? { mine: myProjected.toFixed(1), opponent: opponentProjected.toFixed(1) } : null,
      }
    : undefined;
  return (
    <>
      <MatchupHeroCard model={model} liveSections={liveSections} onOpenPlayer={onOpenPlayer} action={<Button label="Open lineup" onPress={onOpenLineup} />} testID="matchup-hero" />
      {myPct == null ? (
        <AppText style={styles.oddsUnavailable}>{winProbabilityUnavailableMessage(matchup)}</AppText>
      ) : imputedCaveat(matchup.win_probability) ? (
        // The caveat chip says it (the server's note is one tap away), so the plain note line is not repeated.
        <CaveatChip label={imputedCaveat(matchup.win_probability)!.label} note={imputedCaveat(matchup.win_probability)!.note} testID="imputed-caveat" />
      ) : winProbabilityNote(matchup) ? (
        <AppText style={styles.oddsUnavailable}>{winProbabilityNote(matchup)}</AppText>
      ) : null}
    </>
  );
}

function TeamsValues({
  matchup,
  mine,
  opponent,
  leagueId,
  leagueName,
}: {
  matchup: MatchupResponse;
  mine: MatchupSide;
  opponent: MatchupSide;
  leagueId: string;
  leagueName: string;
}) {
  const { colors } = useThemeMode();
  const copy = useExperienceCopy();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const comparison = matchup.comparison!;
  const { myProjected, opponentProjected, margin } = scoreboardFacts(matchup);
  const valueMargin =
    comparison.margin === 0 ? '0' : `${comparison.margin > 0 ? '+' : '-'}${formatSeasonValue(Math.abs(comparison.margin))}`;
  const kickedOff = hasKickedOff(matchup);

  return (
    <CompactModule
      id="matchup.teams"
      title="Teams & values"
      defaultOpen
      icon="compare"
      tone="muted"
      value={teamsValuesValue({ valueMargin, edge: comparison.edge }).text}
      valueTone={teamsValuesValue({ valueMargin, edge: comparison.edge }).tone}
      info={<InfoMark label="this matchup" beginnerOnly lines={[copy.help('matchupIntro'), copy.help('matchupWinProbability')]} />}
      testID="matchup-teams"
      parts={teamsValuesParts({
        myValue: formatSeasonValue(comparison.my_season_value),
        opponentValue: formatSeasonValue(comparison.opponent_season_value),
        valueMargin,
        edge: comparison.edge,
        projectedMargin: margin,
      })}
    >
      <View style={styles.scoreRow}>
        <ScoreSide
          side={mine}
          accent={colors.accent}
          score={mine.has_live_data ? mine.real_points : null}
          projected={myProjected}
          kickedOff={kickedOff}
          leagueId={leagueId}
          leagueName={leagueName}
        />
        <AppText style={styles.vs}>VS</AppText>
        <ScoreSide
          side={opponent}
          accent={colors.violet}
          score={opponent.has_live_data ? opponent.real_points : null}
          projected={opponentProjected}
          kickedOff={kickedOff}
          leagueId={leagueId}
          leagueName={leagueName}
        />
      </View>

      <DashboardStatRow
        topic="matchup"
        style={{ marginBottom: 0 }}
        items={[
          { label: 'Your value', icon: 'american-football-outline', iconColor: colors.success, value: formatSeasonValue(comparison.my_season_value) },
          {
            label: 'Proj margin',
            icon: 'trophy-outline',
            value: margin != null ? formatSigned(margin) : 'n/a',
            tone: margin != null && signedTone(margin) === 'positive' ? 'positive' : undefined,
          },
          { label: 'Their value', icon: 'american-football-outline', iconColor: colors.success, value: formatSeasonValue(comparison.opponent_season_value) },
          {
            label: 'Value margin',
            icon: 'shield-outline',
            iconColor: colors.violet,
            value: valueMargin,
            tone: comparison.edge === 'you' ? 'positive' : undefined,
          },
        ]}
      />
    </CompactModule>
  );
}

function Insights({ matchup, platform }: { matchup: MatchupResponse; platform: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const verdict = matchupVerdict(matchup);
  const actualEdges = matchup.position_edges?.actual ?? null;
  const edges: MatchupPositionEdge[] = actualEdges ?? matchup.position_edges?.suggested ?? [];
  const explanation = edgeExplanation(edges);
  const basis = actualEdges
    ? hasKickedOff(matchup)
      ? `Position edges: your ${platform} lineups, real points for started games plus projections.`
      : `Position edges: this week’s projections for your ${platform} lineups.`
    : `Position edges: projections for each team’s suggested lineup (${platform} lineups aren’t posted yet).`;
  return (
    <CompactModule
      id="matchup.insights"
      title="Matchup insights"
      icon="insights"
      tone="warning"
      value={insightsValue(edges)?.text}
      valueTone={insightsValue(edges)?.tone}
      testID="matchup-insights"
      defaultOpen
      parts={insightsParts(verdict.headline)}
    >
      <View style={{ gap: spacing.sm }}>
        <AppText style={styles.insightsBody}>{explanation ?? 'No position projections yet to compare.'}</AppText>
        {edges.length ? (
          <View style={styles.edgeChips} accessibilityLabel="Position edges">
            {edgeChips(edges).map((chip) => {
              const edge = edges.find((e) => e.position === chip.position)!;
              const eTone = signedTone(edge.edge);
              const color = toneColor(colors, eTone);
              return (
                <View key={chip.position} style={styles.edgeChip}>
                  <Ionicons name={eTone === 'positive' ? 'arrow-up' : eTone === 'risk' ? 'arrow-down' : 'remove'} size={14} color={color} />
                  <PositionBadge position={chip.position} />
                  <AppText style={[styles.edgeValue, { color }]}>{formatSigned(edge.edge)}</AppText>
                </View>
              );
            })}
          </View>
        ) : null}
        <AppText style={styles.footnote}>{basis}</AppText>
        {edgeCountsLine(edges) ? (
          <AppText style={styles.footnote} testID="edge-counts">
            {edgeCountsLine(edges)}
          </AppText>
        ) : null}
        {lineupBasisLine(matchup.my_team, matchup.opponent) ? (
          <AppText style={styles.footnote} testID="lineup-basis">
            {lineupBasisLine(matchup.my_team, matchup.opponent)}
          </AppText>
        ) : null}
      </View>
    </CompactModule>
  );
}

function LineupComparison({
  matchup,
  view,
  onViewChange,
  onPressPlayer,
  leagueId,
  planner,
  ageSeconds,
}: {
  matchup: MatchupResponse;
  view: LineupView;
  onViewChange: (view: LineupView) => void;
  onPressPlayer: (player: LineupPlayer) => void;
  leagueId: string;
  planner: ReturnType<typeof useLineupPlanner>;
  ageSeconds?: number | null;
}) {
  const { colors } = useThemeMode();
  const copy = useExperienceCopy();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const mine = matchup.my_team!;
  const opponent = matchup.opponent!;
  const bestBall = matchup.best_ball === true;
  const actual = view === 'actual';
  const plan = planner.plan;
  const canPlan = !bestBall && plannerBase(matchup, view) != null;
  const rows = useMemo(() => (plan
    ? lineupComparisonRows(
        plan.starters ?? [],
        plannerOpponentPlayers(matchup),
        emptySlotsOf(plan.slots),
        opponent.has_live_data ? (opponent.real_empty_slots ?? []) : (opponent.open_slots ?? []),
      )
    : actual
    ? lineupComparisonRows(
        mine.has_live_data ? mine.real_starters : [],
        opponent.has_live_data ? opponent.real_starters : [],
        mine.real_empty_slots ?? [],
        opponent.real_empty_slots ?? [],
      )
    : lineupComparisonRows(mine.starters, opponent.starters)), [plan, actual, mine, opponent, matchup]);
  const slots = useMemo(() => compareLineupSlots(rows), [rows]);
  const [sort, setSort] = useState<SlotSortMode>('lineup');
  const platform = leaguePlatformName(leagueId);
  const caption =
    (plan
      ? `Tap one of your players to see who could take the slot. A planner only: make the final change in ${platform}.`
      : actual
      ? `Lineups as set in ${platform}.`
      : `Our best lineup for each team, run the same way for both sides. A planner only: set your lineup in ${platform}.`) +
    (hasKickedOff(matchup)
      ? ' Started games show real points; the rest show projections.'
      : ' Numbers are this week’s projections.');

  const totals = lineupTotals(rows);
  return (
    <CompactModule
      id="matchup.lineup"
      title="Lineup comparison"
      icon="compare"
      tone="accent"
      value={lineupValue(rows.length ? totals.mine : null, rows.length ? totals.opponent : null)?.text}
      valueTone={lineupValue(rows.length ? totals.mine : null, rows.length ? totals.opponent : null)?.tone}
      info={<InfoMark label="Lineup Comparison" lines={[caption]} glossary={copy.showsHelp ? ['starter', 'flex', 'rosterSpots', 'injuryDesignations', 'byeWeek'] : undefined} />}
      testID="matchup-lineup"
      defaultOpen
      parts={lineupParts({
        view: actual ? 'actual' : 'suggested',
        mineTotal: rows.length ? totals.mine : null,
        opponentTotal: rows.length ? totals.opponent : null,
        slotCount: rows.length,
        bestBall,
      })}
    >
      {plan ? (
        <PlannerBar
          editing
          busy={plan.busy}
          error={plan.error ?? null}
          baselinePct={plan.baselinePct ?? null}
          currentPct={winPercent(plan.result?.win_probability)}
          leagueId={leagueId}
          onEdit={() => planner.start(view)}
          onReset={planner.resetToSuggested}
          onDone={planner.exit}
          onRetry={planner.retry}
        />
      ) : bestBall ? null : (
        <View style={styles.lineupControls}>
          <FilterDropdownButton<string>
            label="Lineup shown"
            select
            options={LINEUP_VIEW_OPTIONS.map((o) => o.label)}
            value={LINEUP_VIEW_OPTIONS.find((o) => o.value === view)!.label}
            onChange={(label) => onViewChange(LINEUP_VIEW_OPTIONS.find((o) => o.label === label)!.value)}
            testID="matchup-lineup-view"
          />
          {canPlan ? <Button label="Plan lineup" variant="secondary" size="sm" onPress={() => planner.start(view)} /> : null}
        </View>
      )}
      {rows.length === 0 ? (
        <AppText style={styles.emptyNote}>
          {actual ? `${platform} hasn’t posted lineups for this week yet.` : 'No startable players on either roster right now.'}
        </AppText>
      ) : (
        <View style={{ gap: spacing.md }}>
          <ComparisonHeader
            mine={mine}
            opponent={opponent}
            slots={slots}
            odds={matchup.win_probability}
            ageSeconds={ageSeconds}
            live={matchup.game_state === 'live'}
            sort={sort}
            onSort={setSort}
            leagueId={leagueId}
          />
          <SlotList
            slots={slots}
            sort={sort}
            onPressPlayer={onPressPlayer}
            planEditIndex={
              plan
                ? (slot) => {
                    const emptyOrdinal =
                      slot.row.mine === 'empty'
                        ? rows.slice(0, slot.index).filter((r) => r.slot === slot.slot && r.mine === 'empty').length
                        : 0;
                    const editIndex = slotIndexFor(plan.slots, slot.row.mine, slot.slot, emptyOrdinal);
                    return editIndex >= 0 ? () => void planner.openSlot(editIndex) : undefined;
                  }
                : undefined
            }
          />
        </View>
      )}
    </CompactModule>
  );
}

function MoveCard({ move, slotLabel, leagueId, leagueName }: { move: MatchupSuggestedMove; slotLabel: string; leagueId: string; leagueName: string }) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tone = signedTone(move.gain);
  const gainColor = toneColor(colors, tone);
  const [showRange, setShowRange] = useState(false);
  // No range data for either player: no "Weekly range" toggle (it would open onto nothing).
  const rangeRows = rangeDisplayRows(
    [
      { key: 'start', label: 'Start', range: move.range?.start ?? null },
      { key: 'over', label: 'Over', range: move.range?.over ?? null },
    ],
    move.range?.lean?.favors ?? null,
  );
  const overParts = moveOverParts(move);
  return (
    <View style={styles.moveCard}>
      <View style={styles.moveTop}>
      <View style={styles.moveBody}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
          <PositionBadge position={move.slot} label={slotLabel} />
          <AppText style={{ color: colors.successText, fontSize: FS.label, fontWeight: '700' }}>{MATCHUP_COPY.start}</AppText>
        </View>
        <PlayerCard
          variant="compact"
          model={playerCardFromStarter({
            player_id: move.start.player_id,
            name: move.start.name,
            position: move.start.position,
            team: move.start.team,
            tier: move.start.tier,
            injury_label: move.start.injury_label,
            projection:
              move.start.points != null
                ? { status: 'ok', point_estimate: move.start.points }
                : move.start.projection_status
                  ? { status: move.start.projection_status, point_estimate: null }
                  : null,
          })}
          stats={[{ label: 'Proj', value: move.start.points != null ? move.start.points.toFixed(1) : 'n/a' }]}
          onPress={() => {
            if (!move.start.player_id) return;
            openQuickView(
              {
                player_id: move.start.player_id,
                name: move.start.name,
                position: move.start.position,
                team: move.start.team,
                age: null,
                status: null,
                injury_status: null,
                tier: move.start.tier,
                score: null,
                overall_rank: null,
                position_rank: null,
                rank_unavailable_reason: null,
                opportunity_label: null,
              },
              { leagueId, leagueName },
            );
          }}
        />
        <AppText style={styles.moveSub}>
          {move.start.points == null ? `${move.start_note || MATCHUP_COPY.noProjection}. ` : ''}
          {overParts.before}
          {overParts.name != null && move.over?.player_id ? (
            <AppText
              style={[styles.moveSub, { fontWeight: '800', textDecorationLine: 'underline' }]}
              accessibilityRole="link"
              accessibilityLabel={`Open ${overParts.name}`}
              onPress={() =>
                openQuickView(
                  {
                    player_id: move.over!.player_id!,
                    name: move.over!.name,
                    position: move.over!.position,
                    team: move.over!.team,
                    age: null,
                    status: null,
                    injury_status: null,
                    tier: move.over!.tier,
                    score: null,
                    overall_rank: null,
                    position_rank: null,
                    rank_unavailable_reason: null,
                    opportunity_label: null,
                  },
                  { leagueId, leagueName },
                )
              }
            >
              {overParts.name}
            </AppText>
          ) : (
            overParts.name
          )}
          {overParts.after}
        </AppText>
        <WeatherReasonChip notes={move.weather_notes?.filter((note) => note.applied)} />
        {!move.weather_notes?.some((note) => note.applied && note.role === 'start') && move.start.weather_reason ? <WeatherNoteLine note={weatherNote({ reason: move.start.weather_reason })} /> : null}
        {!move.weather_notes?.some((note) => note.applied && note.role === 'over') && move.over?.weather_reason ? <WeatherNoteLine note={weatherNote({ reason: move.over.weather_reason })} testID="weather-note-over" /> : null}
      </View>
      <View style={[styles.gainBox, { borderColor: gainColor }]}>
        <AppText style={[styles.gainValue, { color: gainColor }]}>
          {move.gain != null ? formatSigned(move.gain) : 'n/a'}
        </AppText>
        <AppText style={styles.gainCaption}>{move.locked ? 'Locked' : 'Proj pts'}</AppText>
      </View>
      </View>
      {move.range?.lean ? (
        <AppText style={styles.moveSub} testID="range-lean">
          <AppText style={{ color: colors.accent, fontWeight: '800' }}>{leanLabel(move.range.lean.kind)}</AppText>
          {' · '}
          {move.range.lean.why}
        </AppText>
      ) : null}
      {rangeRows.length > 0 ? (
        <PressableScale style={styles.rangeRow} onPress={() => setShowRange((open) => !open)} hitSlop={LINK_HIT_SLOP} accessibilityRole="button" accessibilityState={{ expanded: showRange }}>
          <AppText style={styles.rangeToggle}>Weekly range</AppText>
          <ExpandChevron open={showRange} />
        </PressableScale>
      ) : null}
      {showRange && rangeRows.length > 0 ? <RangeCompare rows={rangeRows} lean={move.range?.lean ?? null} hideLean hideCaption /> : null}
    </View>
  );
}

function SuggestedMoves({ matchup, leagueId, leagueName }: { matchup: MatchupResponse; leagueId: string; leagueName: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [expanded, setExpanded] = useState(false);
  const platform = leaguePlatformName(leagueId);
  const moves = matchup.suggested_moves ?? null;
  const actualStarters = matchup.my_team?.real_starters ?? [];
  const shown = moves ? (expanded ? moves : moves.slice(0, MOVES_PREVIEW_COUNT)) : [];
  const hasMore = moves != null && moves.length > MOVES_PREVIEW_COUNT;

  return (
    <CompactModule
      id="matchup.moves"
      title="Suggested moves"
      defaultOpen
      icon="moves"
      tone="success"
      value={movesValue(moves)}
      valueTone="success"
      testID="matchup-moves"
      parts={movesParts(moves ? moves.map((m) => ({ startName: m.start.name ?? 'player', gain: m.gain ?? null })) : null)}
    >
      <View style={{ gap: spacing.sm }}>
      {moves === null ? (
        <AppText style={styles.emptyNote}>Suggested moves appear once {platform} has your lineup for this week.</AppText>
      ) : moves.length === 0 ? (
        <AppText style={styles.emptyNote}>Your {platform} lineup already matches our suggested lineup.</AppText>
      ) : (
        <View style={styles.moveList}>
          {shown.map((move) => (
            <MoveCard
              key={`${move.start.player_id}-${move.slot}`}
              move={move}
              slotLabel={moveSlotLabel(move, actualStarters)}
              leagueId={leagueId}
              leagueName={leagueName}
            />
          ))}
        </View>
      )}
      {hasMore ? (
        <PressableScale onPress={() => setExpanded((value) => !value)} hitSlop={LINK_HIT_SLOP} accessibilityRole="button" style={{ alignSelf: 'flex-start' }}>
          <AppText style={styles.viewAll}>{expanded ? 'Show fewer' : `View all (${moves!.length})`}</AppText>
        </PressableScale>
      ) : null}
      <AppText style={styles.footnote}>{RANGE_CAPTION} Weather shows only when it changes a projection.</AppText>
      <AppText style={styles.footnote}>
        The suggested lineup ranks by this week’s projected points (season-long value only breaks ties or fills in where a projection is missing); gains are projected points. FantasyDesk can’t
        change your {platform} lineup, so make any swap in {platform}.
      </AppText>
      </View>
    </CompactModule>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    edgeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    edgeChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: spacing.xs },
    headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    root: { flex: 1, backgroundColor: 'transparent' },
    container: { flex: 1, backgroundColor: 'transparent' },
    content: { padding: spacing.lg, paddingBottom: spacing.xl * 4, gap: spacing.md },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.background,
      padding: spacing.xl,
    },
    error: { color: colors.warning, textAlign: 'center' },
    notice: { color: colors.textSecondary, textAlign: 'center', lineHeight: 20 },
    bestBallNote: { color: colors.textSecondary, lineHeight: 20 },
    weekLabel: { fontSize: FS.body, fontWeight: '700', color: colors.textSecondary },
    liveBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.successFill },
    liveBadgeText: { fontSize: FS.caption, fontWeight: '700', color: colors.successText },
    card: { padding: spacing.lg, gap: spacing.md },
    scoreRow: { flexDirection: 'row', alignItems: 'center' },
    scoreSide: { flex: 1, alignItems: 'center', gap: 2 },
    scoreAvatar: { borderWidth: 2, marginBottom: spacing.xs },
    scoreTeam: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
    scoreRecord: { fontSize: FS.label, color: colors.textTertiary },
    scoreValue: { fontSize: FS.display, fontWeight: '800', color: colors.textPrimary, marginTop: spacing.xs },
    scoreCaption: { fontSize: FS.label, color: colors.textTertiary },
    vs: { fontSize: FS.label, fontWeight: '800', color: colors.textTertiary, letterSpacing: 1, paddingHorizontal: spacing.xs },
    oddsUnavailable: { fontSize: FS.label, color: colors.textTertiary, textAlign: 'center' },
    insightsRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
    insightsText: { flex: 1, gap: spacing.xs },
    verdict: { fontSize: FS.title, fontWeight: '800' },
    insightsBody: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    edgeList: { minWidth: 104, gap: spacing.xs },
    edgeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    edgeValue: { marginLeft: 'auto', fontSize: FS.bodySm, fontWeight: '800' },
    footnote: { fontSize: FS.caption, lineHeight: 17, color: colors.textTertiary },
    rangeRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.xs },
    rangeToggle: { fontSize: FS.label, fontWeight: '700', color: colors.textTertiary },
    emptyNote: { fontSize: FS.bodySm, color: colors.textTertiary, textAlign: 'center', paddingVertical: spacing.md },
    lineupControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    teamHeaderRow: { flexDirection: 'row', alignItems: 'center', paddingBottom: spacing.sm },
    teamHead: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minWidth: 0 },
    teamHeadText: { flex: 1, minWidth: 0, gap: 1 },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    teamHeader: {
      fontSize: FS.label,
      fontWeight: '700',
      lineHeight: 17,
      color: colors.textTertiary,
    },
    tableRow: { flexDirection: 'row', alignItems: 'stretch' },
    cell: { flex: 1, paddingVertical: 10, paddingHorizontal: 6, borderRadius: radii.md, minWidth: 0 },
    cellCenter: { justifyContent: 'center' },
    cellRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    cellRowReverse: { flexDirection: 'row-reverse', alignItems: 'center', gap: 6 },
    cellMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 },
    cellBody: { flex: 1, minWidth: 0 },
    cellName: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary, alignSelf: 'stretch' },
    textRight: { textAlign: 'right' },
    cellProjFinal: { fontSize: FS.caption, color: colors.textSecondary },
    cellTeam: { fontSize: FS.caption, color: colors.textTertiary, alignSelf: 'stretch' },
        cellPoints: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    cellPointsWin: { fontWeight: '800', color: colors.accent },
    cellPointsLose: { fontWeight: '600', color: colors.textTertiary },
    emptySlot: { fontSize: FS.label, fontStyle: 'italic', color: colors.textTertiary },
    slotCell: {
      width: 40,
      alignItems: 'center',
      justifyContent: 'center',
      marginHorizontal: 2,
    },
    totalRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: spacing.xs,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderStrong,
    },
    totalSide: { flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    totalLabel: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.4, color: colors.textTertiary },
    totalValue: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    viewAll: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    moveList: { gap: 0 },
    moveTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    // A divider list inside the module (no card in a card).
    moveCard: {
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    moveSlot: { minWidth: 40, alignItems: 'center' },
    moveBody: { flex: 1, gap: 1, minWidth: 0 },
    moveTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    titleTags: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    moveSub: { fontSize: FS.label, color: colors.textTertiary },
    gainBox: {
      alignItems: 'center',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth,
    },
    gainValue: { fontSize: FS.titleSm, fontWeight: '800' },
    gainCaption: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
