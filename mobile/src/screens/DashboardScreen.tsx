import { TERMS } from '../lib/terms';
import FirstValueOfferCard from '../components/FirstValueOfferCard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import ValueStat from '../components/ValueStat';
import EmptyState from '../components/EmptyState';
import { CommonActions, useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import AccentCard from '../components/AccentCard';
import AnimatedCard from '../components/AnimatedCard';
import Button from '../components/Button';
import SkeletonBlock, { SkeletonCard, SkeletonTodayHero } from '../components/Skeleton';
import ErrorState from '../components/ErrorState';
import StaleNote from '../components/StaleNote';
import TodayOfflinePill from '../components/TodayOfflinePill';
import { setTodayShownAt } from '../lib/offlineToday';
import FreshnessLabel from '../components/FreshnessLabel';
import PushPermissionPrompt from '../components/PushPermissionPrompt';
import CollegeFootballInterestPrompt from '../components/CollegeFootballInterestPrompt';
import EvaluationLensHeaderButton from '../components/EvaluationLensHeaderButton';
import GmStanceHeaderButton from '../components/GmStanceHeaderButton';
import { clearLastLeague } from '../lib/lastLeague';
import { isStaleLeagueError } from '../lib/launchRoute';
import LeagueSwitcherHeaderButton from '../components/LeagueSwitcherHeaderButton';
import GridBackground from '../components/GridBackground';
import IconCircle from '../components/IconCircle';
import InsightRow from '../components/InsightRow';
import PlayerInsightRow from '../components/PlayerInsightRow';
import ExchangeSide from '../components/ExchangeSide';
import RecapReadyCard from '../components/RecapReadyCard';
import TeamAvatar from '../components/TeamAvatar';
import TeamHealthContextBlock, { hasHealthContext } from '../components/TeamHealthContextBlock';
import GuillotineCard from '../components/GuillotineCard';
import DirectionCheckinCard from '../components/DirectionCheckinCard';
import TradeDeadlineCard from '../components/TradeDeadlineCard';
import { DismissibleModule, TodayRestoreLine } from '../components/DismissibleModule';
import TodayMatchupCard from '../components/TodayMatchupCard';
import TodayPriorityCard from '../components/TodayPriorityCard';
import { TodayAllClear, TodayAlsoSection, TodayDoFirstCard, decisionRoute, handledRows } from '../components/TodayDoFirst';
import { nextLockAtMs } from '../lib/lineupLock';
import { LargeTitle } from '../components/TitleKit';
import { TODAY_COPY, todayAlsoRows, todayPriorityFromSwap } from '../lib/todayHeroView';
import TodayOverview from '../components/TodayOverview';
import { useRosterAlerts } from '../lib/useRosterAlerts';
import { boardTile } from '../lib/waiverBoard';
import { buildTodayOverview, byeEntries, waiverBidLine, waiverStealFor, waiverVerdictFor } from '../lib/todayOverview';
import WeeklyMatchupCard from '../components/WeeklyMatchupCard';
import { buildTeamStatusMatchup, buildTeamStatusOdds, buildTeamStatusStanding } from '../lib/teamStatus';
import { bestTradeIdea, todayMatchupMove, todayTradeIdea } from '../lib/todayView';
import StorylineSummaryCard from '../components/StorylineSummaryCard';
import LeagueStandingStrips from '../components/LeagueStandingStrips';
import {
  api,
  type DashboardEntitlementInfo,
  type DashboardItem,
  type DashboardResponse,
  type MatchupResponse,
  type RankedPlayer,
  type TeamRanking,
  type TeamSnapshot,
} from '../lib/api';
import { loadDashboard } from '../lib/dashboardLoad';
import { useAfterFullDashboard } from '../lib/useAfterFullDashboard';
import { todayQueryGates } from '../lib/todayQueryGates';
import type { SignalPlayer } from '../lib/portfolioSignals';
import { categoryMeta } from '../lib/dashboardItemPresentation';
import MetricCard from '../components/MetricCard';
import QuickActionsGrid, { type QuickAction } from '../components/QuickActionsGrid';
import FreeLimitNote from '../components/FreeLimitNote';
import AlertsSection from '../components/AlertsSection';
import SectionHeading from '../components/SectionHeading';
import CompactModule from '../components/CompactModule';
import { listSummaryParts } from '../lib/moduleTemplates';
import BriefingItemPlayers from '../components/BriefingItemPlayers';
import TodayHero from '../components/TodayHero';
import StartHereCard from '../components/StartHereCard';
import BeginnerWeeklyCard from '../components/BeginnerWeeklyCard';
import SwitchToFullToolsPrompt from '../components/SwitchToFullToolsPrompt';
import { buildBeginnerWeekly } from '../lib/beginnerWeekly';
import { useAuth } from '../context/AuthContext';
import DashboardStatRow from '../components/DashboardStatRow';
import ToneBadge from '../components/ToneBadge';
import { trackUse } from '../lib/analytics';
import { WATCH_TAG_LABEL, watchSummary, watchTagKind, watchTitle, watchTrendDirection } from '../lib/dashboardWatch';
import BrandMark from '../components/BrandMark';
import { CONFIDENCE_LEVELS } from '../components/ConfidenceMeter';
import { useOrbClearance } from '../lib/orbLayout';
import { queryKeys } from '../lib/queryKeys';
import { shouldRefetchOnFocus } from '../lib/focusRefetch';
import { STALE_TIME_MS as FOCUS_STALE_TIME_MS } from '../lib/queryClient';
import { formatRank, rankFill } from '../lib/percentile';
import { getLastOpenedRecapId } from '../lib/recapSeen';
import { diffAndRecordSeen } from '../lib/sinceLastCheckIn';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { toneColor } from '../lib/verdictToneTheme';
import { toUserErrorMessage } from '../lib/errorMessages';
import { isInSeason } from '../lib/seasonPhase';
import { useDensity } from '../context/DensityContext';
import { DashboardMore } from '../components/DashboardBlocks';
import { buildDecisionQueue, waiverCutFor, waiverLeadId } from '../lib/decisionQueue';
import { isTradeItem } from '../lib/dashboardLayout';
import InfoMark from '../components/InfoMark';
import { useThemeMode } from '../context/ThemeModeContext';
import { LINK_HIT_SLOP, radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';

type Props = NativeStackScreenProps<RootStackParamList, 'Dashboard'>;
export type DashboardNavigation = Props['navigation'];

// Only destinations mobile can navigate to with just {leagueId, leagueName} —
// "my_team" would need TeamRoster's ownerName/playerIds params, which this
// screen doesn't have on hand, so it's left without a button rather than
// navigating somewhere wrong.
const DESTINATION_BUTTON_LABEL: Record<string, string> = {
  trade_hub: 'Review in Trade Hub',
  waivers: 'Open Waivers',
};
const DESTINATION_ROUTE: Record<string, string> = {
  trade_hub: 'Trades',
  waivers: 'Waivers',
};

/** Player Detail stub for any player a briefing item mentions (web's
 * BriefingItemPlayers chips open that player). */
function playerStubFromSignal(player: SignalPlayer): RankedPlayer {
  return {
    player_id: player.player_id,
    name: player.name || null,
    position: player.position || null,
    team: player.team || null,
    age: null,
    status: null,
    injury_status: player.injury_status || null,
    tier: player.tier || null,
    score: player.score,
    overall_rank: null,
    position_rank: null,
    rank_unavailable_reason: null,
    opportunity_label: null,
  };
}

/** Partitions a dashboard item's route_player_id into the same
 * player-stub shape Player Detail needs to fetch everything else itself —
 * shared by the Hero card and the compact InsightRow rows below it. */
function playerStubFromItem(item: DashboardItem): RankedPlayer {
  return {
    player_id: item.route_player_id,
    name: item.route_player_name || null,
    position: item.route_player_position || null,
    team: item.route_player_team || null,
    age: null,
    status: null,
    injury_status: null,
    tier: item.route_player_tier || null,
    score: item.route_player_score,
    overall_rank: null,
    position_rank: null,
    rank_unavailable_reason: null,
    opportunity_label: null,
  };
}

/** Splits the briefing feed into the three UI_MAGNA_CARTA.md §33 tiers —
 * Top Priority / urgent risks (Watch) / opportunities (Waiver Opportunity +
 * League Movement) — while preserving the server's own within-category
 * ordering. Category is an explicit field already computed server-side
 * (modules.dashboard_workflow); this never re-derives priority itself. */
function groupDashboardItems(items: DashboardItem[]): {
  topPriority: DashboardItem[];
  watch: DashboardItem[];
  opportunity: DashboardItem[];
} {
  const topPriority: DashboardItem[] = [];
  const watch: DashboardItem[] = [];
  const opportunity: DashboardItem[] = [];
  for (const item of items) {
    if (item.category === 'top_priority') topPriority.push(item);
    else if (item.category === 'watch') watch.push(item);
    else opportunity.push(item); // waiver_opportunity, league_movement
  }
  return { topPriority, watch, opportunity };
}

export default function DashboardScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { session } = useAuth();
  const { leagueId, leagueName } = route.params;
  // Alerts is a section of Today: `focus: 'alerts'` (header bell, links, the retired Alerts route) expands it and
  // scrolls to it. The param is cleared once handled so the bell works again.
  const focusAlerts = route.params.focus === 'alerts';
  const scrollRef = useRef<ScrollView>(null);
  const alertsY = useRef<number | null>(null);
  const scrollToAlerts = useCallback(() => {
    if (!focusAlerts || alertsY.current == null) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, alertsY.current - spacing.sm), animated: true });
    navigation.setParams({ focus: undefined });
  }, [focusAlerts, navigation]);
  useEffect(() => {
    scrollToAlerts();
  }, [scrollToAlerts]);
  const [newRecommendationIds, setNewRecommendationIds] = useState<Set<string>>(new Set());
  const { showExplanations } = useDensity();
  const queryClient = useQueryClient();
  // The persisted AsyncStorage cache restores asynchronously — gating on it
  // keeps a query from firing (and racing/overwriting) before last session's
  // cached response has been hydrated back into the in-memory QueryClient.
  const isRestoring = useIsRestoring();

  // Main dashboard payload — the only one of these three with its own
  // hand-rolled instant-paint cache before this PR (dashboardCache.ts, now
  // retired). `useQuery` gives the exact same "show last-known-good
  // instantly, refresh in background" behavior via the persisted QueryClient
  // for all three fetches below, not just this one.
  const dashboardQuery = useQuery({
    queryKey: queryKeys.dashboard(leagueId),
    // Progressive first pass + full call: lib/dashboardLoad.ts (shared with the launch-time prefetch from Home).
    queryFn: () => loadDashboard(queryClient, api.getLeagueDashboard, leagueId),
    enabled: !isRestoring,
  });
  // The hero's reads (team rankings, matchup) leave with the dashboard at mount, like web's page effect: they are above the fold
  // and usually warm, so they no longer wait a round trip for the first pass. Everything BELOW the fold (season sim, guillotine,
  // recap, waivers, roster alerts) waits for the FULL dashboard pass to settle (success or error), or 8 s after the first paint,
  // so those reads never compete with the heavy full pass for the server (lib/afterFullDashboard.ts). Web twin:
  // app/dashboard/[leagueId]/page.tsx (same hook, same gate).
  const firstPaintDone = dashboardQuery.data !== undefined || dashboardQuery.isError;
  const fullPassSettled = !isRestoring && dashboardQuery.fetchStatus === 'idle';
  const { open: belowFoldOpen, arm: armBelowFold, settle: settleBelowFold } = useAfterFullDashboard(leagueId);
  const gates = todayQueryGates(isRestoring, belowFoldOpen);
  useEffect(() => {
    if (firstPaintDone && !fullPassSettled) armBelowFold();
  }, [firstPaintDone, fullPassSettled, armBelowFold]);
  useEffect(() => {
    if (fullPassSettled) settleBelowFold();
  }, [fullPassSettled, settleBelowFold]);
  // League Pulse's source data — previously fetched fresh on every focus
  // with no cache at all, so this section always showed blank/absent until
  // the request resolved. Now benefits from the same cache-first treatment.
  const teamRankingsQuery = useQuery({
    queryKey: queryKeys.teamRankings(leagueId),
    queryFn: () => api.getLeagueTeamRankings(leagueId),
    enabled: gates.hero,
  });
  // Weekly Matchup card — same gap as team rankings; also reused verbatim by
  // MatchupScreen (see that screen's own useQuery), so the two screens now
  // share one cache entry under queryKeys.matchup(leagueId) instead of each
  // fetching it independently.
  const matchupQuery = useQuery({
    queryKey: queryKeys.matchup(leagueId),
    queryFn: () => api.getLeagueMatchup(leagueId),
    enabled: gates.hero,
  });
  // The season simulation (playoff odds) feeds the snapshot strip.
  const simQuery = useQuery({
    queryKey: queryKeys.seasonSim(leagueId),
    queryFn: () => api.getGamesSeasonSim(leagueId),
    enabled: gates.belowFold,
  });
  const guillotineQuery = useQuery({
    queryKey: queryKeys.guillotine(leagueId),
    queryFn: () => api.getLeagueGuillotine(leagueId),
    enabled: gates.belowFold,
  });
  const guillotine = guillotineQuery.data?.is_guillotine ? guillotineQuery.data : null;
  // Backs the "new recap ready" module below — same ready/incomplete gate
  // AlertsScreen's own recap-ready card already uses.
  // Below-the-fold reads (recap, waivers) wait for the same gate as the rest.
  const recapQuery = useQuery({
    queryKey: queryKeys.recap(leagueId),
    queryFn: () => api.getLeagueRecap(leagueId),
    enabled: gates.belowFold,
  });

  // The waivers read behind Today's "Waiver adds" row: the cut for the lead add (the add -> drop pair), the steal and the Waiver
  // Board's best move. Read whenever Today is live, not only when the queue names a lead add (with no Priority Add the board is
  // the only source of a best move); shares the waivers cache the quick view reads. Web twin: lib/useWaiverCut.ts.
  const waiverLead = waiverLeadId(dashboardQuery.data?.items ?? []);
  const waiversQuery = useQuery({
    queryKey: queryKeys.waivers(leagueId),
    queryFn: () => api.getLeagueWaivers(leagueId),
    enabled: gates.belowFold,
  });

  // The roster-news feed: read once for the News row and its "all alerts" panel.
  const rosterAlerts = useRosterAlerts(leagueId, { enabled: belowFoldOpen });

  const dashboardData = dashboardQuery.data;
  // The shared OfflineBanner's "Last updated X ago" reads this stamp: when the Today on screen was last current.
  const dashboardUpdatedAt = dashboardData ? dashboardQuery.dataUpdatedAt : null;
  useEffect(() => {
    setTodayShownAt(dashboardUpdatedAt);
  }, [dashboardUpdatedAt]);
  useEffect(() => () => setTodayShownAt(null), []);
  const items: DashboardItem[] | null = dashboardData?.items ?? null;
  const teamSnapshot: TeamSnapshot | null = dashboardData?.team_snapshot ?? null;
  const quiet = dashboardData?.quiet ?? false;
  const entitlement: DashboardEntitlementInfo | null = dashboardData?.entitlement ?? null;
  const notReadyReason: string | null = dashboardData?.reason || null;
  const teamRankings: TeamRanking[] | null = teamRankingsQuery.data?.teams ?? null;
  const matchup: MatchupResponse | null = matchupQuery.data ?? null;
  // Ready AND not yet opened on this device (lib/recapSeen.ts, by recap_id —
  // see that module's docstring for why id rather than week number) is what
  // makes this a "new, unopened" alert rather than a permanent button —
  // coridian_'s brief. Starts opened=true so a slower AsyncStorage read
  // never flashes the card for a recap this device already saw.
  const readyRecap = recapQuery.data?.recap && !recapQuery.data.recap.incomplete ? recapQuery.data.recap : null;
  const [recapOpened, setRecapOpened] = useState(true);
  useEffect(() => {
    if (!readyRecap) {
      setRecapOpened(true);
      return;
    }
    let cancelled = false;
    (async () => {
      const lastOpenedId = await getLastOpenedRecapId(leagueId);
      if (!cancelled) setRecapOpened(lastOpenedId === readyRecap.recap_id);
    })();
    return () => {
      cancelled = true;
    };
  }, [leagueId, readyRecap?.recap_id]);
  const showRecapModule = readyRecap != null && !recapOpened;

  // No data at all yet (neither a persisted cache hit nor a prior in-memory
  // fetch) — the one case that still needs a blank-slate spinner. Once any
  // data exists, it paints immediately and a failed background refetch below
  // never un-paints it.
  const loading = isRestoring || dashboardQuery.isPending;
  // A background refetch failing after we already have content to show
  // should never blank the whole screen back to an error page — that would
  // defeat the entire point of showing cached data first. Only surface the
  // full-page error when there's truly nothing to show instead.
  const error =
    dashboardQuery.isError && !dashboardData
      ? toUserErrorMessage(dashboardQuery.error, 'Failed to load Today.')
      : null;

  // Diffs each successful dashboard payload's recommendation ids against
  // what this device last saw — same "Since your last check-in" bookkeeping
  // the old useFocusEffect did on every live fetch resolution, now
  // triggered off every successful query resolution (initial or background
  // refetch) instead.
  useEffect(() => {
    if (!dashboardData || dashboardData.reason) return;
    let cancelled = false;
    (async () => {
      const { newIds } = await diffAndRecordSeen(
        leagueId,
        dashboardData.items.map((item) => item.recommendation_id),
      );
      if (!cancelled) {
        setNewRecommendationIds(newIds);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [dashboardData, leagueId]);

  useScreenHeaderTitle(navigation, TERMS.today, leagueName);

  // Opened straight from launch (lib/launchRoute.ts): nothing under this screen, so give the header a way to Home, and if the
  // league turns out to be gone, forget it and fall back to Home instead of leaving the user on a dead Today.
  const staleLaunchLeague =
    dashboardQuery.isError && !dashboardData && isStaleLeagueError(dashboardQuery.error) && !navigation.canGoBack();
  useEffect(() => {
    if (!staleLaunchLeague) return;
    void clearLastLeague();
    navigation.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'Home' }] }));
  }, [staleLaunchLeague, navigation]);

  useEffect(() => {
    navigation.setOptions({
      headerLeft: navigation.canGoBack()
        ? undefined
        : () => (
            <PressableScale hitSlop={8} onPress={() => navigation.navigate('Home')} accessibilityRole="button" accessibilityLabel="All leagues">
              <Ionicons name="home-outline" size={20} color={colors.textPrimary} />
            </PressableScale>
          ),
      headerRight: () => (
        <View style={styles.headerButtonRow}>
          <PressableScale hitSlop={8} onPress={() => navigation.navigate('Dashboard', { leagueId, leagueName, focus: 'alerts' })} accessibilityRole="button" accessibilityLabel="Alerts">
            <Ionicons name="notifications-outline" size={20} color={colors.textPrimary} />
          </PressableScale>
          <LeagueSwitcherHeaderButton leagueId={leagueId} leagueName={leagueName} />
          <EvaluationLensHeaderButton leagueId={leagueId} />
          <GmStanceHeaderButton leagueId={leagueId} />
        </View>
      ),
    });
  }, [navigation, leagueId, leagueName, colors, styles]);

  // Regaining focus refetches a query only when its data is older than the
  // 30 s staleTime, was invalidated elsewhere (e.g. a roster/lineup edit
  // calls invalidateQueries), or last errored. A blanket invalidate here
  // ignored staleTime and refired 5 requests on every tab return. Cached
  // data stays on screen throughout. cancelRefetch:false keeps an in-flight
  // request instead of restarting it.
  useFocusEffect(
    useCallback(() => {
      const now = Date.now();
      const keys = [
        queryKeys.dashboard(leagueId),
        queryKeys.teamRankings(leagueId),
        queryKeys.matchup(leagueId),
        queryKeys.recap(leagueId),
        queryKeys.waivers(leagueId),
      ];
      for (const queryKey of keys) {
        const state = queryClient.getQueryState(queryKey);
        if (shouldRefetchOnFocus(state, now, FOCUS_STALE_TIME_MS)) {
          void queryClient.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false });
        }
      }
    }, [queryClient, leagueId]),
  );

  if (loading) {
    // Height-reserving skeleton in the loaded screen's order (stat strip,
    // Today card, watchlist rows, activity cards) so nothing jumps on load.
    return (
      <View style={styles.root}>
        <GridBackground />
        <ScrollView
          style={styles.container}
          contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}
          scrollEnabled={false}
        >
          {/* Same order as the loaded screen: Needs attention, This week, Trade ideas, My Team, More. */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {[0, 1, 2, 3].map((index) => (
              <View key={index} style={{ flexBasis: '48%', flexGrow: 1 }}>
                <SkeletonBlock height={52} radius={radii.md} />
              </View>
            ))}
          </View>
          <SkeletonCard rows={5} />
          <SkeletonCard rows={4} />
          <SkeletonCard rows={3} />
          <SkeletonBlock height={44} radius={radii.md} />
        </ScrollView>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <ErrorState
          title="Couldn't load your briefing"
          message={error}
          onRetry={() => void dashboardQuery.refetch()}
        />
      </View>
    );
  }

  if (notReadyReason) {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <EmptyState icon="time-outline" title="Not ready yet" subtitle={NOT_READY_MESSAGES[notReadyReason] ?? "Couldn't build Today for this league."} />
        <TodayHero
          thisWeek={dashboardData?.this_week}
          leagueId={leagueId}
          leagueName={leagueName}
          onNavigate={(name, params) => (navigation.navigate as (name: string, params?: object) => void)(name, params)}
        />
      </View>
    );
  }

  // `quiet` is a server-side override that suppresses the whole feed (even
  // if `items` technically has entries) in favor of a single steady-state
  // message — same all-or-nothing contract the pre-rebuild screen used, so
  // grouping is computed off an effectively-empty list rather than the raw
  // `items` whenever this is true.
  const showEmptyState = quiet || !items || items.length === 0;
  const grouped = groupDashboardItems(showEmptyState ? [] : items!);
  const navigate = (name: string, params?: object) => (navigation.navigate as (name: string, params?: object) => void)(name, params);
  // The trade idea lives in the Trades block and a "lineup set" row in the Now
  // strip, so the Next moves list never repeats them (lib/dashboardLayout.ts).
  const tradeItems = grouped.topPriority.filter(isTradeItem);
  // The Decision Queue (lib/decisionQueue.ts): one ranked, deduped list of what needs a decision. The hero leads with its top
  // decision; what the queue did not take stays in "This week" and the modules below.
  const matchupLine = buildTeamStatusMatchup(matchup);
  const queue = buildDecisionQueue<DashboardItem>({
    now: new Date(),
    waiverCut: waiverCutFor(waiversQuery.data, waiverLead),
    moves: matchup?.suggested_moves,
    openSlots: matchup?.open_slots?.length ?? 0,
    thisWeek: dashboardData?.this_week,
    items: grouped.topPriority,
    tradeWindow: dashboardData?.trade_window,
    tradeIdeaCount: tradeItems.length,
    entitlement: entitlement ? { isPremium: entitlement.is_premium, hiddenCount: entitlement.hidden_count } : null,
    nextGame: matchupLine ? { week: matchupLine.week, opponentName: matchupLine.opponentName } : dashboardData?.this_week?.week ? { week: dashboardData.this_week.week, opponentName: '' } : null,
    injuredStarters: teamSnapshot?.injured_starters ?? null,
    lockAtMs: nextLockAtMs(matchup?.my_team?.starters, Date.now()),
  });
  // Holds the place only while the lineup row would otherwise read "all starters active" before the matchup has said otherwise.
  const queuePending = matchupQuery.isPending && queue.total === 0;
  // The glance modules read the standing / odds / rooms models once; each fact lives in exactly one module.
  const standing = buildTeamStatusStanding({
    snapshot: teamSnapshot,
    rankings: teamRankings,
    standingsAvailable: teamRankingsQuery.data?.standings_available,
    myRosterId: matchup?.my_team?.roster_id,
    odds: buildTeamStatusOdds(simQuery.data),
  });
  const deadlinePassed = Boolean(dashboardData?.trade_window?.trade_deadline_passed);
  // The best trade: the biggest positive gain. An idea that costs the user value is never the headline (lib/todayView.ts).
  const ideas = tradeItems.map(todayTradeIdea);
  const idea = bestTradeIdea(ideas);
  const bestMove = todayMatchupMove(queue.all.find((d) => d.kind === 'lineup')?.swaps);
  const priority = matchupQuery.isPending ? null : todayPriorityFromSwap(bestMove?.swap);
  const watchItems = [...grouped.watch, ...grouped.opportunity];
  // The six-row "This week" overview (lib/todayOverview.ts): always the same rows; nothing is estimated here.
  const lineupDecision = queue.all.find((d) => d.kind === 'lineup');
  const waiverDecision = queue.all.find((d) => d.kind === 'waiver') ?? null;
  const overview = buildTodayOverview({
    unavailable: null,
    lineup: {
      known: !matchupQuery.isPending && matchupLine != null,
      unavailableReason: matchupQuery.isPending ? 'Reading your lineup' : matchup?.reason ? 'No lineup to check right now' : 'Lineup unavailable right now',
      swaps: lineupDecision?.swaps ?? [],
      openSlots: matchup?.open_slots?.length ?? 0,
      roster: matchup?.my_team?.starters ?? null,
    },
    waiver: { decision: waiverDecision, bid: waiverBidLine(waiversQuery.data, waiverDecision?.players[0]?.id), verdict: waiverVerdictFor(waiversQuery.data, waiverDecision?.players[0]?.id), steal: waiverStealFor(waiversQuery.data), board: boardTile(waiversQuery.data?.waiver_board), readState: waiversQuery.data ? 'ready' : waiversQuery.isError ? 'unavailable' : 'pending' },
    trade: { idea: deadlinePassed ? null : idea, ideasLoading: false, tradeWindow: dashboardData?.trade_window },
    news: { items: rosterAlerts.items, unavailableReason: rosterAlerts.loading ? 'Reading your news' : rosterAlerts.unavailable, nowMs: Date.now() },
    nextWeek: { currentWeek: dashboardData?.this_week?.week ?? dashboardData?.trade_window?.current_week ?? null, byes: byeEntries(watchItems) },
    playoffs: { standing, teamRank: teamSnapshot && teamSnapshot.power_rank != null ? { value: formatRank(teamSnapshot.power_rank, teamSnapshot.power_rank_tied), of: teamRankings && teamRankings.length > 1 ? teamRankings.length : null } : null },
    decisions: queue.all,
  });
  // "Your 3 things this week" (beginner accounts only, shown by the card): read from the overview and matchup above.
  // "Do this first": the top-ranked decision (lib/decisionQueue.ts), once the matchup read has settled.
  const heroDecision = matchupQuery.isPending ? null : queue.next;
  const heroIsLineup = heroDecision?.kind === 'lineup';
  const beginnerItems = matchupQuery.isPending ? [] : buildBeginnerWeekly({ overview, matchup: matchupLine ? { week: matchupLine.week, opponentName: matchupLine.opponentName } : null });
  const hasNewsFeed = rosterAlerts.rostered.length > 0 || watchItems.length > 0 || rosterAlerts.roundupNotice != null || rosterAlerts.recapReadyWeek != null;
  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView ref={scrollRef} style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}>
      {/* Module order: lib/dashboardLayout.ts DASHBOARD_MODULE_ORDER (same on web). */}
      <View style={styles.titleRow}>
        <LargeTitle>{TODAY_COPY.title}</LargeTitle>
      </View>
      {session?.user?.id ? (
        <StartHereCard
          userId={session.user.id}
          accountCreatedAt={session.user.created_at}
          leagueId={leagueId}
          leagueName={leagueName}
          onNavigate={navigate}
        />
      ) : null}

      {dashboardData ? <StaleNote updatedAt={dashboardQuery.dataUpdatedAt} refreshFailed={dashboardQuery.isRefetchError} /> : null}
      {/* Served from last-known provider data after a failed refresh: say how old it is (shared FreshnessLabel). */}
      {dashboardData?.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={dashboardData.sleeper_data_as_of} /> : null}

      <FreshnessLabel datasets={['values', 'injuries']} />

      {dashboardData?.platform_notice ? (
        <AppText style={{ color: colors.textSecondary, fontSize: FS.label }}>{dashboardData.platform_notice}</AppText>
      ) : null}

      {/* The best lineup swap is Today's hero (photos, one big number, Set lineup); the matchup card below drops its own move line. */}
      {/* "Do this first": the top-ranked decision. A lineup swap keeps its two-photo card; every other kind uses the shared hero. */}
      {heroIsLineup && priority && bestMove ? (
        <View style={styles.heroGap}>
          <DismissibleModule leagueId={leagueId} id="hero" label={TODAY_COPY.doThisFirst}>
          <TodayPriorityCard
            view={priority}
            kicker={`${TODAY_COPY.doThisFirst} · Lineup`}
            onPress={() => navigate('Matchup', bestMove.swap.out?.id && bestMove.swap.replacement?.id ? { leagueId, leagueName, plan: 'swap', out: bestMove.swap.out.id, in: bestMove.swap.replacement.id } : { leagueId, leagueName, plan: 'all' })}
          />
          </DismissibleModule>
        </View>
      ) : heroDecision ? (
        <View style={styles.heroGap}>
          <DismissibleModule leagueId={leagueId} id="hero" label={TODAY_COPY.doThisFirst}>
          <TodayDoFirstCard
            decision={heroDecision}
            bidLine={heroDecision.kind === 'waiver' ? overview.rows.find((r) => r.key === 'waivers')?.chip : null}
            onPress={() => {
              const r = decisionRoute(heroDecision, leagueId, leagueName);
              navigate(r.name, r.params);
            }}
          />
          </DismissibleModule>
        </View>
      ) : null}

      {/* This week's matchup: the one place Today states the score and the win chance (ring card, tap expands the swing players). */}
      {matchupQuery.isPending ? (
        <SkeletonTodayHero />
      ) : matchupLine ? (
        <DismissibleModule leagueId={leagueId} id="matchup" label="this week's matchup">
        <TodayMatchupCard line={matchupLine} matchup={matchup} leagueId={leagueId} leagueName={leagueName} onOpenMatchup={() => navigate('Matchup', { leagueId, leagueName })} move={heroDecision ? undefined : bestMove ? { text: bestMove.text, onPress: () => navigate('Matchup', bestMove.swap.out?.id && bestMove.swap.replacement?.id ? { leagueId, leagueName, plan: 'swap', out: bestMove.swap.out.id, in: bestMove.swap.replacement.id } : { leagueId, leagueName, plan: 'all' }) } : null} />
        </DismissibleModule>
      ) : null}

      {heroDecision && todayAlsoRows(queue.all.filter((d) => d !== heroDecision), 3).length > 0 ? (
        <DismissibleModule leagueId={leagueId} id="also" label={TODAY_COPY.alsoToday}>
          <TodayAlsoSection
            decisions={queue.all.filter((d) => d !== heroDecision)}
            onOpen={(d) => {
              const r = decisionRoute(d, leagueId, leagueName);
              navigate(r.name, r.params);
            }}
          />
        </DismissibleModule>
      ) : null}
      {heroDecision && handledRows(overview.rows).length > 0 ? (
        <DismissibleModule leagueId={leagueId} id="allclear" label={TODAY_COPY.allClear}>
          <TodayAllClear rows={overview.rows} />
        </DismissibleModule>
      ) : null}

      <SwitchToFullToolsPrompt />

      {beginnerItems.length > 0 ? (
        <DismissibleModule leagueId={leagueId} id="beginner" label="this week's checklist">
          <BeginnerWeeklyCard items={beginnerItems} leagueId={leagueId} leagueName={leagueName} onNavigate={navigate} />
        </DismissibleModule>
      ) : null}

      {/* A few times a season: does the declared direction still fit? Server-decided,
          dismissible, once per moment (modules/direction_checkin.py). Same slot on web. */}
      <TradeDeadlineCard leagueId={leagueId} ideas={ideas} totalIdeas={tradeItems.length} onOpen={() => navigate('Trades', { leagueId, leagueName })} />

      <DirectionCheckinCard leagueId={leagueId} leagueName={leagueName} onNavigate={navigate} />

      <View
        onLayout={(event) => {
          alertsY.current = event.nativeEvent.layout.y;
          scrollToAlerts();
        }}
      >
        <TodayOverview
          overview={overview}
          leagueId={leagueId}
          leagueName={leagueName}
          onNavigate={navigate}
          onReadAlert={rosterAlerts.markRead}
          pending={queuePending}
          proUpsell={queue.proUpsell}
          entitlement={entitlement}
          quietReason={dashboardData?.quiet_reason}
          forceNewsOpen={focusAlerts}
          newsBody={
            hasNewsFeed ? (
              <AlertsSection
                leagueId={leagueId}
                leagueName={leagueName}
                alerts={rosterAlerts}
                watchBody={
                  <WatchlistRows
                    snapshot={null}
                    items={watchItems}
                    leagueId={leagueId}
                    leagueName={leagueName}
                    navigation={navigation}
                    newRecommendationIds={newRecommendationIds}
                    showExplanations={showExplanations}
                  />
                }
              />
            ) : undefined
          }
        />
      </View>

      {/* First-run trial offer, after the person has seen their own Today
          briefing (paywall after connect). Dismissible; nothing is gated. */}
      <FirstValueOfferCard isPremium={entitlement?.is_premium === true} />

      {guillotine ? <GuillotineCard data={guillotine} /> : null}

      {/* Quiet restore line: only while something is dismissed (this session only). Easy to remove with DismissibleModule. */}
      <TodayRestoreLine leagueId={leagueId} />

      {/* Secondary modules stay collapsed behind "More" so the actionable ones
          above are reachable without scrolling past them. */}
      <DashboardMore>
        {readyRecap ? (
          <View>
            <SectionHeading title="Storylines" icon="newspaper-outline" />
            <StorylineSummaryCard recap={readyRecap} onPress={() => navigation.navigate('News', { leagueId, leagueName, initialTab: 'league' })} />
          </View>
        ) : null}
        {showRecapModule && readyRecap ? (
          <RecapReadyCard
            week={readyRecap.week}
            onPress={() => navigation.navigate('News', { leagueId, leagueName, initialTab: 'league' })}
          />
        ) : null}
        {!guillotine && matchup && !buildTeamStatusMatchup(matchup) ? (
          <WeeklyMatchupCard
            matchup={matchup}
            onPress={() => navigation.navigate('Matchup', { leagueId, leagueName })}
          />
        ) : null}
        <View>
          <SectionHeading
            title="Quick Actions"
            icon="apps-outline"
            info={
              <InfoMark
                label="this screen"
                beginnerOnly
                lines={[`Home base for ${leagueName}: your trades, this week's moves, your team and waiver suggestions, plus quick access to everything else.`]}
              />
            }
          />
          <DashboardQuickActions
            leagueId={leagueId}
            leagueName={leagueName}
            navigation={navigation}
            // Sleeper's current week off the matchup this screen already
            // loads, bucketed by the same rule as the server's
            // gm_plan.derive_season_phase (lib/seasonPhase.ts) — no dates.
            inSeason={isInSeason(matchup?.week)}
          />
        </View>
        <LeagueStandingStrips leagueId={leagueId} onNavigate={navigate} />
      </DashboardMore>

      {/* One-off prompts last: they never sit between the user and the first action. */}
      <CollegeFootballInterestPrompt />
      <PushPermissionPrompt leagueLoaded={!!session?.user?.id && !!dashboardData} />
      </ScrollView>
      <TodayOfflinePill bottom={orbClearance} />
    </View>
  );
}

const NOT_READY_MESSAGES: Record<string, string> = {
  no_sleeper_username_linked:
    "Link your Sleeper username on the web app first. Today needs to know which roster is yours.",
  sleeper_user_not_found: "Couldn't find that Sleeper account. Double-check the linked username on the web app.",
  not_a_member_of_league: "You don't appear to own a team in this league.",
  empty_roster: "This roster doesn't have any players yet.",
};

// Same icon/color per destination GmOrb's own menu already uses (Trade Hub
// 'shuffle-outline'/premium, Players 'people-outline'/violet, Waivers
// 'swap-horizontal-outline'/success, Draft Center 'albums-outline'/premium)
// — IconCircle's own docstring is "a list of rows scans by color before it
// scans by label," which only holds if the same destination always gets
// the same color everywhere, not a fresh one invented per screen.
//
// Season-aware 4th slot (tap-depth audit #8): during the NFL regular season
// and playoffs it's My Team (lineup / start-sit is the weekly job; shirt
// icon + success green, same as the orb's My Team row) instead of Draft
// Picks, which keeps its orb row and My Team's own draft link. Offseason
// (or no current week known yet) keeps Draft Picks. Same 4 slots either way.
function quickActions(
  colors: ThemeColors,
  inSeason: boolean,
): Array<{
  label: string;
  route: 'Trades' | 'Players' | 'Waivers' | 'DraftCenter' | 'MyTeam' | 'Matchup' | 'News' | 'Teams' | 'GmPlan';
  icon: React.ComponentProps<typeof IconCircle>['name'];
  color: string;
}> {
  return [
    { label: 'Trade Hub', route: 'Trades', icon: 'shuffle-outline', color: colors.accent },
    { label: 'Players', route: 'Players', icon: 'people-outline', color: colors.violet },
    { label: 'Waivers', route: 'Waivers', icon: 'swap-horizontal-outline', color: colors.success },
    inSeason
      ? { label: 'My Team', route: 'MyTeam', icon: 'shirt-outline', color: colors.success }
      : { label: 'Draft Picks', route: 'DraftCenter', icon: 'albums-outline', color: colors.accent },
    // Second row: the League Overview shortcuts (Matchup, News, Teams) now
    // live here, plus the one GM Plan entry. Same icon/color per destination
    // as GmOrb.
    { label: 'Matchup', route: 'Matchup', icon: 'american-football-outline', color: colors.success },
    { label: 'News', route: 'News', icon: 'newspaper-outline', color: colors.accent },
    { label: 'League Rankings', route: 'Teams', icon: 'people-circle-outline', color: colors.violet },
    { label: 'GM Plan', route: 'GmPlan', icon: 'map-outline', color: colors.accent },
  ];
}

/** Navigation shortcuts to the app's other hubs — secondary context, not
 * the answer to "what should I do next," so it lives below the actionable
 * feed. Renders through the shared QuickActionsGrid component so any other
 * hub-style screen (League Detail) gets the exact same tile affordance
 * rather than a page-specific reimplementation. */
function DashboardQuickActions({
  leagueId,
  leagueName,
  navigation,
  inSeason,
}: {
  leagueId: string;
  leagueName: string;
  navigation: DashboardNavigation;
  inSeason: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const actions: QuickAction[] = quickActions(colors, inSeason).map((action) => ({
    key: action.route,
    label: action.label,
    icon: action.icon,
    color: action.color,
    onPress: () =>
      action.route === 'News'
        ? navigation.navigate('News', { leagueId, leagueName, initialTab: 'league' })
        : navigation.navigate(action.route, { leagueId, leagueName }),
  }));
  return <QuickActionsGrid actions={actions} style={styles.quickActionsGrid} />;
}

function DestinationButton({
  item,
  leagueId,
  leagueName,
  navigation,
}: {
  item: DashboardItem;
  leagueId: string;
  leagueName: string;
  navigation: DashboardNavigation;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const label = DESTINATION_BUTTON_LABEL[item.destination];
  const routeName = DESTINATION_ROUTE[item.destination];
  if (!label || !routeName) return null;
  return (
    <Button
      variant="secondary"
      style={styles.destButton}
      label={label.toUpperCase()}
      onPress={() => {
        if (!routeName) return;
        (navigation.navigate as (name: string, params?: object) => void)(routeName, { leagueId, leagueName });
      }}
    />
  );
}

/** Starter Strength, Bench Strength and Injuries only; renders under the
 * "My Team" heading together with the record/rank/age strip. */
export function TeamSnapshotRow({ snapshot, leagueSize = null }: { snapshot: TeamSnapshot; leagueSize?: number | null }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const injuredCount = snapshot.injured_starters;
  return (
    <View style={styles.snapshotSection}>
      <DashboardStatRow
        info={{ glossary: ['starterStrength', 'benchStrength'] }}
        items={[
          {
            label: 'Starter Strength',
            icon: 'link-outline',
            value: snapshot.starter_rank != null ? formatRank(snapshot.starter_rank, !!snapshot.starter_rank_tied) : '—',
            fill: rankFill(snapshot.starter_rank, leagueSize),
          },
          {
            label: 'Bench Strength',
            icon: 'layers-outline',
            value: snapshot.bench_rank != null ? formatRank(snapshot.bench_rank, !!snapshot.bench_rank_tied) : '—',
            fill: rankFill(snapshot.bench_rank, leagueSize),
          },
          {
            label: 'Injuries',
            icon: 'medkit-outline',
            value: injuredCount != null ? (injuredCount > 0 ? String(injuredCount) : 'Stable') : '—',
            valueColor: injuredCount != null && injuredCount > 0 ? colors.danger : undefined,
          },
        ]}
      />
    </View>
  );
}

function TopPriorityTradeCard({
  item,
  leagueId,
  leagueName,
  navigation,
  isNew,
  showExplanations,
  hideAction = false,
}: {
  item: DashboardItem;
  leagueId: string;
  leagueName: string;
  navigation: DashboardNavigation;
  isNew: boolean;
  showExplanations: boolean;
  /** The Trades block owns the block's one action; hide the card's own button. */
  hideAction?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const presentation = item.presentation!;
  const gain = presentation.trade_gain;
  const gainColor = gain > 0 ? colors.successBright : colors.textSecondary;
  const gainChipColor = gain > 0 ? colors.successMuted : gain < 0 ? colors.dangerMuted : colors.backgroundElevated;
  const confidenceLevel = CONFIDENCE_LEVELS[presentation.trade_confidence_label?.toLowerCase()] ?? 1;
  const routeName = DESTINATION_ROUTE[item.destination];

  return (
    <AccentCard
      glow
      accent={colors.accent}
      style={styles.card}
      onPress={
        routeName
          ? () => (navigation.navigate as (name: string, params?: object) => void)(routeName, { leagueId, leagueName })
          : undefined
      }
    >
      <View style={styles.cardHeaderRow}>
        <Ionicons name="flash" size={15} color={colors.accent} style={styles.cardIcon} />
        <AppText style={[styles.cardLabel, { color: colors.accent }]}>TOP PRIORITY</AppText>
        {isNew ? <ToneBadge solid size="xs" label="NEW" color={colors.accent} textColor={colors.onAccent} style={{ marginLeft: 4 }} /> : null}
        <ToneBadge label="Trade" icon="swap-horizontal" color={colors.textSecondary} style={styles.tradeBadge} />
      </View>
      <AppText style={styles.cardHeadline}>{presentation.partner_team_name}</AppText>

      <View style={styles.sidesStack}>
        <ExchangeSide side="send" assets={presentation.trade_package.send} />
        <ExchangeSide side="get" assets={presentation.trade_package.receive} />
      </View>

      <View style={styles.valueRow}>
        <View style={[styles.valueChip, { backgroundColor: gainChipColor }]}>
          <ValueStat
            align="flex-start"
            label={`Trade value / ${presentation.trade_market_realism_label}`}
            value={`${gain > 0 ? '+' : ''}${gain}`}
            color={gainColor}
          />
        </View>
      </View>
      <View style={styles.meterRow}>
        <AppText style={styles.meterLabel}>CONFIDENCE</AppText>
        <View style={styles.meterSegments}>
          {[1, 2, 3].map((segment) => (
            <View
              key={segment}
              style={[
                styles.meterSegment,
                { backgroundColor: segment <= confidenceLevel ? colors.accent : colors.borderStrong },
              ]}
            />
          ))}
        </View>
        <AppText style={styles.meterValue}>{presentation.trade_confidence_label}</AppText>
      </View>

      {showExplanations && item.reason ? <AppText style={styles.cardReason}>{item.reason}</AppText> : null}
      {hideAction ? null : <DestinationButton item={item} leagueId={leagueId} leagueName={leagueName} navigation={navigation} />}
    </AccentCard>
  );
}

/** The Hero card for any Top Priority item — trade-shaped ones get the rich
 * send/receive treatment above; anything else (e.g. a "Roster Pressure" or
 * "Injury Alert" tile promoted to top priority with no trade attached)
 * still gets full-card, glow-eligible-by-category emphasis rather than
 * shrinking to an InsightRow, since this is literally the screen's single
 * most important answer. */
export function BriefingCard({
  item,
  leagueId,
  leagueName,
  navigation,
  isNew,
  showExplanations,
  hideAction = false,
}: {
  item: DashboardItem;
  leagueId: string;
  leagueName: string;
  navigation: DashboardNavigation;
  isNew: boolean;
  showExplanations: boolean;
  hideAction?: boolean;
}) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (item.presentation?.trade_package) {
    return (
      <TopPriorityTradeCard
        item={item}
        leagueId={leagueId}
        leagueName={leagueName}
        navigation={navigation}
        isNew={isNew}
        showExplanations={showExplanations}
        hideAction={hideAction}
      />
    );
  }
  const meta = categoryMeta(colors)[item.category] ?? categoryMeta(colors).watch;
  // A tile that points at exactly one player (e.g. "1 injured starter") used
  // to be a dead end with no way to see who it meant — same lean-player
  // pattern AlertsScreen already uses for its own matched-player taps, since
  // Player Detail fetches everything else itself from player_id.
  const openPlayer = item.route_player_id
    ? () => openQuickView(playerStubFromItem(item), { leagueId, leagueName })
    : undefined;
  return (
    <AccentCard glow accent={meta.color} style={styles.card} onPress={openPlayer}>
      <View style={styles.cardHeaderRow}>
        <Ionicons name={meta.icon} size={15} color={meta.color} style={styles.cardIcon} />
        <AppText style={[styles.cardLabel, { color: meta.color }]}>{meta.label.toUpperCase()}</AppText>
        {isNew ? <ToneBadge solid size="xs" label="NEW" color={colors.accent} textColor={colors.onAccent} style={{ marginLeft: 4 }} /> : null}
        {/* Real signal for why this tile leads the priority ladder (roster
            need > injury pressure > future risk > upgrade opportunity) —
            not a fabricated confidence score, since that ladder is a strict
            step-function. See modules.dashboard_engine.NEED_TIER_LABELS. */}
        {item.tier_label ? (
          <ToneBadge label={item.tier_label} color={colors.textSecondary} style={styles.tradeBadge} />
        ) : null}
      </View>
      <AppText style={styles.cardHeadline}>{item.headline}</AppText>
      {showExplanations && item.reason ? <AppText style={styles.cardReason}>{item.reason}</AppText> : null}
      <BriefingItemPlayers
        item={item}
        onPressPlayer={(player) =>
          openQuickView(playerStubFromSignal(player), { leagueId, leagueName })
        }
      />
      <DestinationButton item={item} leagueId={leagueId} leagueName={leagueName} navigation={navigation} />
    </AccentCard>
  );
}

/** Compact row rendering for a non-hero Watch/Waiver Opportunity/League
 * Movement item — see components/InsightRow.tsx. Preserves every
 * interaction the old per-item AnimatedCard had (player drill-down via row
 * press, destination CTA via the trailing action chip), just at the
 * "short analytical conclusion" visual weight Magna Carta §28 calls for. */
function DashboardInsightRow({
  item,
  leagueId,
  leagueName,
  navigation,
  isNew,
  showExplanations,
  last,
}: {
  item: DashboardItem;
  leagueId: string;
  leagueName: string;
  navigation: DashboardNavigation;
  isNew: boolean;
  showExplanations: boolean;
  last: boolean;
}) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const { colors } = useThemeMode();
  const baseMeta = categoryMeta(colors)[item.category] ?? categoryMeta(colors).watch;
  const tagKind = watchTagKind(item);
  const tagColor = tagKind === 'trending' ? (watchTrendDirection(item) === 'up' ? colors.success : toneColor(colors, 'negative')) : tagKind === 'injury' ? colors.premium : tagKind === 'waiver' ? colors.success : tagKind === 'bye' ? colors.premium : baseMeta.color;
  const meta = { ...baseMeta, label: WATCH_TAG_LABEL[tagKind] ?? baseMeta.label, color: tagColor };
  const routeName = DESTINATION_ROUTE[item.destination];
  const onActionPress = routeName
    ? () => (navigation.navigate as (name: string, params?: object) => void)(routeName, { leagueId, leagueName })
    : undefined;
  const onPress = item.route_player_id
    ? () => openQuickView(playerStubFromItem(item), { leagueId, leagueName })
    : onActionPress; // no player: the row itself opens the item's destination

  // Every other player the item names (web shows all of them, not just the
  // route player) via the shared BriefingItemPlayers.
  const playersBlock = (excludePlayerId: string | null) => (
    <BriefingItemPlayers
      item={item}
      excludePlayerId={excludePlayerId}
      onPressPlayer={(player) =>
        openQuickView(playerStubFromSignal(player), { leagueId, leagueName })
      }
    />
  );

  if (item.route_player_id) {
    // Some tiles' headline text IS just the player's own name (e.g. a
    // waiver/trade target) — CompactPlayerModule already renders that
    // identity, so showing it again as a text line would just duplicate it.
    // Other tiles' headline is a real conclusion (e.g. "2 injured
    // starters") that the player module can't express, so that text stays.
    const headlineIsPlayerName =
      item.headline.trim().toLowerCase() === item.route_player_name.trim().toLowerCase();
    return (
      <PlayerInsightRow
        icon={meta.icon}
        color={meta.color}
        label={meta.label}
        headline={headlineIsPlayerName ? null : item.headline}
        isNew={isNew}
        onPress={onPress}
        last={last}
        playerId={item.route_player_id}
        playerName={item.route_player_name || null}
        position={item.route_player_position || null}
        team={item.route_player_team || null}
        tier={item.route_player_tier || null}
        value={item.route_player_score}
        valueLabel="VALUE"
        detail={watchSummary(item)}
        detailLines={2}
      >
        {playersBlock(item.route_player_id)}
      </PlayerInsightRow>
    );
  }

  return (
    <InsightRow
      icon={meta.icon}
      color={meta.color}
      label={meta.label}
      headline={watchTitle(item)}
      detail={watchSummary(item)}
      isNew={isNew}
      onPress={onPress}
      last={last}
    >
      {playersBlock(null)}
    </InsightRow>
  );
}

/**
 * Alerts: urgent risks and opportunities as one list. Folds in
 * the team-health block (key injuries) as its leading row. Each row carries a
 * TRENDING / INJURY / WAIVER tag; a trend indicator on the right appears only
 * when the item has a real figure (see lib/dashboardWatch.ts).
 */
export function WatchlistRows({
  snapshot,
  items,
  leagueId,
  leagueName,
  navigation,
  newRecommendationIds,
  showExplanations,
}: {
  /** The key-injuries block; null on Today, where the swap stack owns injured starters. */
  snapshot: TeamSnapshot | null;
  items: DashboardItem[];
  leagueId: string;
  leagueName: string;
  navigation: DashboardNavigation;
  newRecommendationIds: Set<string>;
  showExplanations: boolean;
}) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const showHealth = hasHealthContext(snapshot);
  if (!showHealth && items.length === 0) return null;

  // Defensive only: a trade-shaped item should land in top_priority, but if
  // one doesn't it still gets the full send/receive treatment.
  const richItems = items.filter((item) => item.presentation?.trade_package);
  const rowItems = items.filter((item) => !item.presentation?.trade_package);

  return (
    <>
      {richItems.map((item, index) => (
        <TopPriorityTradeCard
          key={`watch-trade-${index}`}
          item={item}
          leagueId={leagueId}
          leagueName={leagueName}
          navigation={navigation}
          isNew={newRecommendationIds.has(item.recommendation_id)}
          showExplanations={showExplanations}
        />
      ))}
      {showHealth || rowItems.length > 0 ? (
        <AnimatedCard style={styles.groupCard}>
          {showHealth ? (
            <TeamHealthContextBlock
              snapshot={snapshot!}
              last={rowItems.length === 0}
              onPlayerPress={(player) =>
                openQuickView({
                    player_id: player.player_id,
                    name: player.name || null,
                    position: player.position || null,
                    team: player.team || null,
                    age: null,
                    status: null,
                    injury_status: player.injury_status || null,
                    tier: player.tier || null,
                    score: player.player_value_score,
                    overall_rank: null,
                    position_rank: null,
                    rank_unavailable_reason: null,
                    opportunity_label: null,
                  }, { leagueId, leagueName })
              }
            />
          ) : null}
          {rowItems.map((item, index) => (
            <DashboardInsightRow
              key={`watch-${index}`}
              item={item}
              leagueId={leagueId}
              leagueName={leagueName}
              navigation={navigation}
              isNew={newRecommendationIds.has(item.recommendation_id)}
              showExplanations={showExplanations}
              last={index === rowItems.length - 1}
            />
          ))}
        </AnimatedCard>
      ) : null}
    </>
  );
}

/**
 * Alerts (the sample preview's form): urgent risks and opportunities as one list. Folds in the team-health block
 * (key injuries) as its leading row. On the live Today the watchlist is folded into the Alerts section instead
 * (components/AlertsSection.tsx `watchBody`), so each thing to watch appears once.
 */
export function WatchlistAlertsSection({
  snapshot,
  items,
  leagueId,
  leagueName,
  navigation,
  newRecommendationIds,
  showExplanations,
}: {
  snapshot: TeamSnapshot | null;
  items: DashboardItem[];
  leagueId: string;
  leagueName: string;
  navigation: DashboardNavigation;
  newRecommendationIds: Set<string>;
  showExplanations: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const showHealth = hasHealthContext(snapshot);
  if (!showHealth && items.length === 0) return null;
  return (
    <View style={styles.groupSection}>
      <CompactModule
        id="today.watchlist"
        title={TERMS.alerts}
        label="Alerts"
        testID="dashboard-watchlist"
        tone="warning"
        parts={listSummaryParts({
          count: items.length + (showHealth ? 1 : 0),
          noun: 'alert',
          highlights: [items[0]?.headline ?? (showHealth ? 'Key injuries on your roster' : null)],
        })}
      >
        <WatchlistRows snapshot={snapshot} items={items} leagueId={leagueId} leagueName={leagueName} navigation={navigation} newRecommendationIds={newRecommendationIds} showExplanations={showExplanations} />
      </CompactModule>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 4 },
  titleRow: { marginBottom: spacing.sm },
  heroGap: { marginBottom: spacing.md },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  disclaimer: { fontSize: FS.label, color: colors.textSecondary, marginBottom: spacing.lg, lineHeight: 18, textAlign: 'center' },
  // Dashboard's content container has no `gap` (everything else here relies
  // on manual marginBottom), so the shared grid's own spacing is overridden
  // here rather than the grid inventing an opinion about screen spacing —
  // the wrapping `quickActionsSection` (below) now owns that spacing since
  // the grid sits under its own SectionHeading in secondary context.
  quickActionsGrid: { marginBottom: 0 },
  standingStrips: { gap: spacing.md, marginTop: spacing.md },
  quickActionsSection: { marginTop: spacing.lg, marginBottom: spacing.md },
  // Shared "grouped surface" wrapper for the Needs Attention / Opportunities
  // tiers — one AnimatedCard containing several InsightRows with internal
  // dividers, per Magna Carta §12, instead of a full card per item.
  groupSection: { marginBottom: spacing.md },
  groupCard: { padding: spacing.lg, paddingVertical: spacing.xs },
  checkInBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accentMuted,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  checkInText: { fontSize: FS.label, fontWeight: '600', color: colors.accent, flexShrink: 1 },
  snapshotSection: { marginBottom: spacing.md },
  viewAll: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
  activityRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'stretch', marginBottom: spacing.md },
  activityCell: { flex: 1, minWidth: 0 },
  snapshotRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  // Per-instance MetricCard sizing overrides (Dashboard's League Snapshot
  // only) — see the comment at the call site.
  snapshotTileThird: { minWidth: '30%', flexBasis: '30%' },
  snapshotTileHalf: { minWidth: '48%', flexBasis: '48%' },
  card: { gap: 0, marginBottom: spacing.sm },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs },
  cardIcon: { marginRight: spacing.xs },
  cardLabel: { fontSize: FS.caption, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
  cardHeadline: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, marginBottom: 4 },
  cardReason: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20, marginTop: spacing.sm },
  tradeBadge: { marginLeft: 'auto' },
  sidesStack: { gap: spacing.sm, marginTop: spacing.sm },
  valueRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start',
    alignItems: 'center',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
  },
  // A soft tinted chip around the number, not just colored text — "obvious
  // but not sloppy" per coridian_'s brief, so the value result reads as the
  // one clear headline of the row instead of competing with its own label.
  valueChip: {
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  meterRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.md },
  meterLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.4 },
  meterSegments: { flexDirection: 'row', gap: 3 },
  meterSegment: { width: 18, height: 5, borderRadius: radii.pill },
  meterValue: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
  destButton: { marginTop: spacing.md, borderColor: colors.accent, paddingVertical: spacing.sm },
  emptyCard: {
    alignItems: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  emptyText: { fontSize: FS.body, color: colors.textSecondary, textAlign: 'center', lineHeight: 22 },
  notReadyText: { textAlign: 'center', color: colors.textSecondary, lineHeight: 20 },
  });
}
