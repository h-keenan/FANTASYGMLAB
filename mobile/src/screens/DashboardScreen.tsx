import { TERMS } from '../lib/terms';
import { tradeHubRouteParams, tradeIdeaHeadlinePlayerId } from '../lib/tradeIdeaTarget';
import NotReadyState from '../components/NotReadyState';
import { todayReasonMessage } from '../lib/notReadyPages';
import FirstValueOfferCard from '../components/FirstValueOfferCard';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InteractionManager, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import AfterFirstPaint from '../components/AfterFirstPaint';
import AppText from '../components/AppText';
import ValueStat from '../components/ValueStat';
import EmptyState from '../components/EmptyState';
import { CommonActions, useFocusEffect, useScrollToTop } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import AccentCard from '../components/AccentCard';
import AnimatedCard from '../components/AnimatedCard';
import Button from '../components/Button';
import SkeletonBlock, { SkeletonCard, SkeletonTodayHero } from '../components/Skeleton';
import ErrorState from '../components/ErrorState';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import StaleNote from '../components/StaleNote';
import TodayOfflinePill from '../components/TodayOfflinePill';
import { setTodayShownAt } from '../lib/offlineToday';
import FreshnessLabel from '../components/FreshnessLabel';
import PushPermissionPrompt from '../components/PushPermissionPrompt';
import CollegeFootballInterestPrompt from '../components/CollegeFootballInterestPrompt';
import { HeaderBack } from '../components/AppHeader';
import LeagueHeaderMenu from '../components/LeagueHeaderMenu';
import { clearLastLeague } from '../lib/lastLeague';
import { importedPlatformLabel, isEspnLeagueId, leagueRecapAvailable, leagueServes, notAvailableMessage } from '../lib/leaguePlatform';
import { isStaleLeagueError } from '../lib/launchRoute';
import GridBackground from '../components/GridBackground';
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
import { TodayLineupMeters, TodayMoves, TodayOtherLeagues, TodayScores, TodayStrength } from '../components/TodayHome';
import { todayGames } from '../lib/todayDay';
import { dayGamesToViews, lineupMeterRows, otherLeagueRows, outlookRows, playerFactsById, strengthRings } from '../lib/todayHome';
import { gameViews } from '../lib/deskView';
import { setLastLeague } from '../lib/lastLeague';
import { popTrail, pushTrail } from '../lib/leagueTrail';
import { useDeskRefresh, useDeskState } from '../lib/useDesk';
import { buildDoThisFirst } from '../lib/todayFirst';
import { TodayAllClear, handledRows } from '../components/TodayDoFirst';
import { nextLockAtMs } from '../lib/lineupLock';
import { TODAY_COPY } from '../lib/todayHeroView';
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
import { useValuationLens } from '../context/ValuationLensContext';
import { dashboardStaleTime, loadDashboard } from '../lib/dashboardLoad';
import { useAfterFullDashboard } from '../lib/useAfterFullDashboard';
import { todayQueryGates } from '../lib/todayQueryGates';
import type { SignalPlayer } from '../lib/portfolioSignals';
import { categoryMeta } from '../lib/dashboardItemPresentation';
import MetricCard from '../components/MetricCard';
import FreeLimitNote from '../components/FreeLimitNote';
import AlertsSection from '../components/AlertsSection';
import SectionHeading from '../components/SectionHeading';
import CompactModule from '../components/CompactModule';
import { listSummaryParts } from '../lib/moduleTemplates';
import BriefingItemPlayers from '../components/BriefingItemPlayers';
import TodayHero from '../components/TodayHero';
import StartHereCard from '../components/StartHereCard';
import BeginnerWeeklyCard from '../components/BeginnerWeeklyCard';
import TodayHealthModule from '../components/TodayHealthModule';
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
import LeagueSettingsCard from '../components/LeagueSettingsCard';
import { shouldAskOnToday, type SettingsCheck } from '../lib/leagueSettingsCheck';
import { useAfterLeagueSettingsSaved } from '../lib/leagueSettingsRefresh';
import { shouldRefetchOnFocus } from '../lib/focusRefetch';
import { STALE_TIME_MS as FOCUS_STALE_TIME_MS } from '../lib/queryClient';
import { formatRank, rankFill } from '../lib/percentile';
import { getLastOpenedRecapId } from '../lib/recapSeen';
import { diffAndRecordSeen } from '../lib/sinceLastCheckIn';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { toneColor } from '../lib/verdictToneTheme';
import { toUserErrorMessage } from '../lib/errorMessages';
import { useDensity } from '../context/DensityContext';
import { DashboardMore } from '../components/DashboardBlocks';
import { buildDecisionQueue, waiverCutFor, waiverLeadId } from '../lib/decisionQueue';
import { isTradeItem } from '../lib/dashboardLayout';
import { useThemeMode } from '../context/ThemeModeContext';
import { LINK_HIT_SLOP, radii, rhythm, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { useFooterScrollHandler } from '../lib/footerScrollUI';
import Animated from 'react-native-reanimated';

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

/** The longest Today waits for the settings check before it paints without it. */
const SETTINGS_WAIT_MS = 2500;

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
  const scrollRef = useRef<ScrollView>(null) as React.RefObject<ScrollView>;
  const footerScroll = useFooterScrollHandler(); // hide/show of the footer decided on the UI thread
  // Tapping the open Today tab in the footer scrolls to the top (after popping the tab's stack to this page).
  useScrollToTop(scrollRef);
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
  const isRestoringCache = useIsRestoring();
  // The league's valuation lens (redraft -> Non-Dynasty, or the Value view the person picked). Every read below sends it and carries it in
  // its cache key; nothing reads until it is known, so a redraft league never shows Dynasty numbers first. Web twin: lensReady.
  const { lens, lensReady } = useValuationLens(leagueId);
  const isRestoring = isRestoringCache || !lensReady;

  // The one-time "Check your league settings" read, started with the page's other reads. Today waits for it (at most
  // SETTINGS_WAIT_MS) so the card is there with the rest of the screen and never pushes it down later. An older server (404) or a
  // failed read means no card. Only an imported league can have a guessed setting: a Sleeper league never asks or waits.
  // Web twin: app/dashboard/[leagueId]/page.tsx.
  const mayAskSettings = isEspnLeagueId(leagueId);
  const settingsQuery = useQuery({
    queryKey: queryKeys.settingsCheck(leagueId),
    queryFn: () =>
      new Promise<SettingsCheck | null>((resolve) => {
        const timer = setTimeout(() => resolve(null), SETTINGS_WAIT_MS);
        api.getLeagueSettingsCheck(leagueId).then(
          (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          () => {
            clearTimeout(timer);
            resolve(null);
          },
        );
      }),
    enabled: !isRestoringCache && mayAskSettings,
    staleTime: 60_000,
  });
  const afterSettingsSaved = useAfterLeagueSettingsSaved(leagueId);
  const [settingsDone, setSettingsDone] = useState(false);

  // Main dashboard payload — the only one of these three with its own
  // hand-rolled instant-paint cache before this PR (dashboardCache.ts, now
  // retired). `useQuery` gives the exact same "show last-known-good
  // instantly, refresh in background" behavior via the persisted QueryClient
  // for all three fetches below, not just this one.
  const dashboardQuery = useQuery({
    queryKey: queryKeys.dashboard(leagueId, lens),
    // Progressive first pass + full call: lib/dashboardLoad.ts (shared with the launch-time prefetch from Home).
    queryFn: () => loadDashboard(queryClient, api.getLeagueDashboard, leagueId, lens),
    enabled: !isRestoring,
    staleTime: (q) => dashboardStaleTime(q.state.data, FOCUS_STALE_TIME_MS),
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
  // The next tab over (Team) loads from this cache when opened: warm its two reads once Today has fully settled and the screen is
  // idle. Same gate as the other below-the-fold reads, so it never competes with the full dashboard pass; one request each,
  // skipped when the cache is already fresh (prefetchQuery honours staleTime).
  useEffect(() => {
    if (!belowFoldOpen) return;
    const task = InteractionManager.runAfterInteractions(() => {
      void queryClient.prefetchQuery({ queryKey: queryKeys.myTeam(leagueId, lens), queryFn: () => api.getLeagueMyTeam(leagueId, { lens }) });
      void queryClient.prefetchQuery({ queryKey: queryKeys.myTeamNeeds(leagueId, lens), queryFn: () => api.getLeagueMyTeamNeeds(leagueId, { lens }) });
    });
    return () => task.cancel();
  }, [belowFoldOpen, leagueId, lens, queryClient]);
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
    queryKey: queryKeys.teamRankings(leagueId, lens),
    queryFn: () => api.getLeagueTeamRankings(leagueId, { lens }),
    enabled: gates.hero,
  });
  // Weekly Matchup card — same gap as team rankings; also reused verbatim by
  // MatchupScreen (see that screen's own useQuery), so the two screens now
  // share one cache entry under queryKeys.matchup(leagueId, lens) instead of each
  // fetching it independently.
  const matchupQuery = useQuery({
    queryKey: queryKeys.matchup(leagueId, lens),
    queryFn: () => api.getLeagueMatchup(leagueId, { lens }),
    enabled: gates.hero,
  });
  // The season simulation (playoff odds) feeds the snapshot strip.
  const simQuery = useQuery({
    queryKey: queryKeys.seasonSim(leagueId, lens),
    queryFn: () => api.getGamesSeasonSim(leagueId, { lens }),
    // Reads an imported league's platform cannot answer are skipped, not tried (lib/leaguePlatform.ts leagueServes).
    enabled: gates.belowFold && leagueServes(leagueId, '/games/season-sim'),
  });
  const guillotineQuery = useQuery({
    queryKey: queryKeys.guillotine(leagueId, lens),
    queryFn: () => api.getLeagueGuillotine(leagueId, { lens }),
    enabled: gates.belowFold && leagueServes(leagueId, '/guillotine'),
  });
  const guillotine = guillotineQuery.data?.is_guillotine ? guillotineQuery.data : null;
  // The team-strength rings read the needs model's slot ranks (older servers send none: the section hides).
  const needsQuery = useQuery({
    queryKey: queryKeys.myTeamNeeds(leagueId, lens),
    queryFn: () => api.getLeagueMyTeamNeeds(leagueId, { lens }),
    enabled: gates.belowFold && !isEspnLeagueId(leagueId),
  });
  // The bench players a lineup move starts: the matchup read only carries starters, so their rating and projection come from your roster read (the cache the Team page shares).
  const rosterQuery = useQuery({
    queryKey: queryKeys.myTeam(leagueId, lens),
    queryFn: () => api.getLeagueMyTeam(leagueId, { lens }),
    // Same gate as every other read: not before the cache is restored and the league's lens is known (no first read under the default lens).
    enabled: !isRestoring && lensReady && !isEspnLeagueId(leagueId),
    retry: false,
  });
  // The server's own per-room league ranks (the team profile of your roster); an older server may not answer: the rings then use the starter slot's rank.
  const myRosterId = matchupQuery.data?.my_team?.roster_id;
  const profileQuery = useQuery({
    queryKey: queryKeys.teamProfile(leagueId, myRosterId ?? ''),
    queryFn: () => api.getTeamProfile(leagueId, myRosterId as string),
    enabled: gates.belowFold && Boolean(myRosterId) && !isEspnLeagueId(leagueId),
    retry: false,
  });
  // Your other leagues and the NFL scores strip read the app's shared saved-then-fresh store (lib/deskData.ts). Hydrating it is
  // local; the refresh (two network reads) is mounted only once the below-the-fold gate is open, so it never competes with Today.
  const deskState = useDeskState();
  // Backs the "new recap ready" module below — same ready/incomplete gate
  // AlertsScreen's own recap-ready card already uses.
  // Below-the-fold reads (recap, waivers) wait for the same gate as the rest.
  const recapQuery = useQuery({
    queryKey: queryKeys.recap(leagueId),
    queryFn: () => api.getLeagueRecap(leagueId),
    // An imported league (ESPN, Yahoo, MFL, Fleaflicker) has no weekly recap: don't ask for one (lib/leaguePlatform.ts).
    enabled: gates.belowFold && leagueRecapAvailable(leagueId),
  });

  // The waivers read behind Today's "Waiver adds" row: the cut for the lead add (the add -> drop pair), the steal and the Waiver
  // Board's best move. Read whenever Today is live, not only when the queue names a lead add (with no Priority Add the board is
  // the only source of a best move); shares the waivers cache the quick view reads. Web twin: lib/useWaiverCut.ts.
  const waiverLead = waiverLeadId(dashboardQuery.data?.items ?? []);
  const waiversQuery = useQuery({
    queryKey: queryKeys.waivers(leagueId, lens),
    queryFn: () => api.getLeagueWaivers(leagueId, { lens }),
    enabled: gates.belowFold && leagueServes(leagueId, '/waivers'),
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
  // The settings check is waited for on a cold first read only: a saved copy of Today paints at once, as always.
  const [painted, setPainted] = useState(false);
  const waitForSettings = !painted && mayAskSettings && settingsQuery.isPending && dashboardQuery.isFetchedAfterMount;
  const loading = isRestoring || dashboardQuery.isPending || waitForSettings;
  if (!loading && !painted) setPainted(true);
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

  // Opened straight from launch (lib/launchRoute.ts): nothing under this screen (the header menu has "Your leagues"), and if the
  // league turns out to be gone, forget it and fall back to Home instead of leaving the user on a dead Today.
  const staleLaunchLeague =
    dashboardQuery.isError && !dashboardData && isStaleLeagueError(dashboardQuery.error) && !navigation.canGoBack();
  useEffect(() => {
    if (!staleLaunchLeague) return;
    void clearLastLeague();
    navigation.dispatch(CommonActions.reset({ index: 0, routes: [{ name: 'Home' }] }));
  }, [staleLaunchLeague, navigation]);

  // Back after "Other leagues" returns to the league you came from (the screen is swapped, not stacked): the header's back button
  // and the system back both do it; with no trail, back is whatever it was.
  const cameFrom = route.params.cameFrom;
  const backToTrail = useCallback(() => {
    const back = popTrail(cameFrom);
    if (!back) return false;
    void setLastLeague({ leagueId: back.to.leagueId, leagueName: back.to.leagueName });
    navigation.replace('Dashboard', { leagueId: back.to.leagueId, leagueName: back.to.leagueName, cameFrom: back.rest.length > 0 ? back.rest : undefined });
    return true;
  }, [cameFrom, navigation]);
  useEffect(() => {
    if (!cameFrom || cameFrom.length === 0) return;
    navigation.setOptions({ headerLeft: () => <HeaderBack onPress={() => void backToTrail()} /> });
    return navigation.addListener('beforeRemove', (event) => {
      const type = event.data.action.type;
      if (type !== 'GO_BACK' && type !== 'POP') return;
      event.preventDefault();
      backToTrail();
    });
  }, [navigation, cameFrom, backToTrail]);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <LeagueHeaderMenu leagueId={leagueId} leagueName={leagueName}
          extras={[{ key: 'alerts', title: 'Alerts', iconName: 'notifications-outline', onPress: () => navigation.navigate('Dashboard', { leagueId, leagueName, focus: 'alerts' }) }]}
         />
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
      if (!lensReady) return;
      const now = Date.now();
      const keys = [
        queryKeys.dashboard(leagueId, lens),
        queryKeys.teamRankings(leagueId, lens),
        queryKeys.matchup(leagueId, lens),
        queryKeys.recap(leagueId),
        queryKeys.waivers(leagueId, lens),
      ];
      for (const queryKey of keys) {
        const state = queryClient.getQueryState(queryKey);
        if (shouldRefetchOnFocus(state, now, FOCUS_STALE_TIME_MS)) {
          void queryClient.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false });
        }
      }
    }, [queryClient, leagueId, lens, lensReady]),
  );

  // Pull down (or "Check again" on the not-ready note) re-reads the same five reads the focus refetch above keeps current.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const refreshToday = useCallback(async () => {
    setPullRefreshing(true);
    try {
      await Promise.allSettled([
        queryClient.refetchQueries({ queryKey: queryKeys.dashboard(leagueId, lens), exact: true }),
        queryClient.refetchQueries({ queryKey: queryKeys.teamRankings(leagueId, lens), exact: true }),
        queryClient.refetchQueries({ queryKey: queryKeys.matchup(leagueId, lens), exact: true }),
        queryClient.refetchQueries({ queryKey: queryKeys.recap(leagueId), exact: true }),
        queryClient.refetchQueries({ queryKey: queryKeys.waivers(leagueId, lens), exact: true }),
      ]);
    } finally {
      setPullRefreshing(false);
    }
  }, [queryClient, leagueId, lens]);

  if (loading) {
    // Height-reserving skeleton in the loaded screen's order (stat strip,
    // Today card, watchlist rows, activity cards) so nothing jumps on load.
    return (
      <View style={styles.root}>
        <GridBackground />
        <ScrollView {...FOOTER_SCROLL}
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
      // Scrollable with a pull to retry: on a small phone or a big text size the note and the hero must not be cut off.
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingTop: headerHeight, paddingBottom: orbClearance, flexGrow: 1, justifyContent: 'center' }]}
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void refreshToday()} />}
        testID="today-not-ready"
      >
        <NotReadyState
          reason={notReadyReason}
          message={todayReasonMessage(notReadyReason, importedPlatformLabel(leagueId), dashboardData?.league_status) ?? "Couldn't build Today for this league."}
          onRetry={() => void refreshToday()}
        />
        <TodayHero
          thisWeek={dashboardData?.this_week}
          leagueId={leagueId}
          leagueName={leagueName}
          onNavigate={(name, params) => (navigation.navigate as (name: string, params?: object) => void)(name, params)}
        />
      </ScrollView>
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
  // The first pass leaves the trade search out (trade_ideas_deferred): while the full pass is out the ideas are loading; once it has
  // settled and the data on screen is still the first pass, that read failed. Never reads as "Nothing worth sending". Web twin: tradeIdeasFailed.
  const tradeIdeasDeferred = Boolean(dashboardData?.trade_ideas_deferred);
  const tradeIdeasLoading = tradeIdeasDeferred && dashboardQuery.fetchStatus === 'fetching';
  const tradeIdeasFailed = tradeIdeasDeferred && !tradeIdeasLoading;
  const bestMove = todayMatchupMove(queue.all.find((d) => d.kind === 'lineup')?.swaps);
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
    waiver: { decision: waiverDecision, bid: waiverBidLine(waiversQuery.data, waiverDecision?.players[0]?.id), verdict: waiverVerdictFor(waiversQuery.data, waiverDecision?.players[0]?.id), steal: waiverStealFor(waiversQuery.data), board: boardTile(waiversQuery.data?.waiver_board), readState: waiversQuery.data ? 'ready' : waiversQuery.isError ? 'unavailable' : 'pending', unavailableReason: leagueServes(leagueId, '/waivers') ? null : notAvailableMessage(leagueId) },
    trade: { idea: deadlinePassed ? null : idea, ideasLoading: tradeIdeasLoading, ideasFailed: tradeIdeasFailed, tradeWindow: dashboardData?.trade_window },
    news: { items: rosterAlerts.items, unavailableReason: rosterAlerts.loading ? 'Reading your news' : rosterAlerts.unavailable, nowMs: Date.now() },
    nextWeek: { currentWeek: dashboardData?.this_week?.week ?? dashboardData?.trade_window?.current_week ?? null, byes: byeEntries(watchItems) },
    playoffs: { standing, teamRank: teamSnapshot && teamSnapshot.power_rank != null ? { value: formatRank(teamSnapshot.power_rank, teamSnapshot.power_rank_tied), of: teamRankings && teamRankings.length > 1 ? teamRankings.length : null } : null },
    decisions: queue.all,
  });
  // "Your 3 things this week" (beginner accounts only, shown by the card): read from the overview and matchup above.
  // "Do this first": the top-ranked decision (lib/decisionQueue.ts), once the matchup read has settled.
  const first = matchupQuery.isPending ? null : buildDoThisFirst(queue, overview);
  const heroDecision = first?.decision ?? null;
  const beginnerItems = matchupQuery.isPending ? [] : buildBeginnerWeekly({ overview, matchup: matchupLine ? { week: matchupLine.week, opponentName: matchupLine.opponentName } : null });
  // The new Today's data (lib/todayHome.ts): numbers behind each Move's gauges, the lineup meters, the scores strip.
  const moveFacts = playerFactsById([
    matchup?.my_team?.starters,
    matchup?.my_team?.real_starters,
    matchup?.opponent?.starters,
    waiversQuery.data?.priority_adds,
    // Roster read (starters and bench): its projection is `lineup_points` only when that field's basis says so.
    [...(rosterQuery.data?.starters ?? []), ...(rosterQuery.data?.bench ?? [])].map((p) => ({
      player_id: p.player_id,
      overall_rating: p.overall_rating,
      tier: p.tier,
      score: p.score,
      projection: p.lineup_points_basis === 'projection' && p.lineup_points != null ? { point_estimate: p.lineup_points } : null,
    })),
  ]);
  const lineupRows = lineupMeterRows(matchup as never);
  const week = matchup?.week ?? dashboardData?.this_week?.week ?? null;
  const nowMs = Date.now();
  const liveGames = deskState.snapshot.live?.games?.length ? gameViews(deskState.snapshot.live, null, nowMs) : [];
  const matchupGames = dayGamesToViews(todayGames(matchup), { season: deskState.snapshot.live?.season ?? null, week: matchup?.week ?? null });
  const scoreGames = liveGames.length ? liveGames : matchupGames.length ? matchupGames : gameViews(null, deskState.snapshot.glance, nowMs);
  const hasNewsFeed = rosterAlerts.rostered.length > 0 || watchItems.length > 0 || rosterAlerts.roundupNotice != null || rosterAlerts.recapReadyWeek != null;
  // With the Moves cards on screen the same actions would read twice (Also today, All clear), so they fold into the one collapsed More; the Alerts deep link keeps them in the page so it can scroll to them.
  const foldOverview = !matchupQuery.isPending && queue.all.length > 0 && !focusAlerts;
  const overviewBlock = (
    <>
      <View
        style={styles.sectionLead}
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
          heroKind={first?.kind ?? null}
          showHandled={!heroDecision}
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

      {/* Everything already handled, folded into one collapsed group under the overview. */}
      {heroDecision && handledRows(overview.rows).length > 0 ? (
        <DismissibleModule leagueId={leagueId} id="allclear" label={TODAY_COPY.allClear}>
          <TodayAllClear rows={overview.rows} />
        </DismissibleModule>
      ) : null}

    </>
  );

  return (
    <View style={styles.root}>
      <GridBackground />
      <Animated.ScrollView onScroll={footerScroll} scrollEventThrottle={16} ref={scrollRef as any} refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={() => void refreshToday()} />} style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight }]}>
      {/* Module order: lib/dashboardLayout.ts DASHBOARD_MODULE_ORDER (same on web). */}
      {/* The title and its freshness lines are ONE head group (rhythm.title between them); the content container's gap (rhythm.stack) spaces every module under it. Web twin: data-testid="today-head". */}
      <View style={styles.head} testID="today-head">
        {dashboardData ? <StaleNote updatedAt={dashboardQuery.dataUpdatedAt} refreshFailed={dashboardQuery.isRefetchError} /> : null}
        {/* Served from last-known provider data after a failed refresh: say how old it is (shared FreshnessLabel). */}
        {dashboardData?.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={dashboardData.sleeper_data_as_of} style={styles.headLine} /> : null}
        <FreshnessLabel datasets={['values', 'injuries']} style={styles.headLine} />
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

      {dashboardData?.platform_notice ? (
        <AppText style={{ color: colors.textSecondary, fontSize: FS.label }}>{dashboardData.platform_notice}</AppText>
      ) : null}

      {/* At most this one card, above the best move; it is gone for good after Save or Not now. */}
      {!settingsDone && settingsQuery.data && shouldAskOnToday(settingsQuery.data) ? (
        <LeagueSettingsCard
          leagueId={leagueId}
          check={settingsQuery.data}
          onSaved={afterSettingsSaved}
          onDone={(fresh) => {
            setSettingsDone(true);
            queryClient.setQueryData(queryKeys.settingsCheck(leagueId), fresh);
          }}
        />
      ) : null}

      {/* This week's matchup: the one place Today states the score and the win chance (ring card, tap expands the swing players). */}
      {matchupQuery.isPending ? (
        <SkeletonTodayHero />
      ) : matchupLine ? (
        <DismissibleModule leagueId={leagueId} id="matchup" label="this week's matchup">
        <TodayMatchupCard line={matchupLine} matchup={matchup} leagueId={leagueId} leagueName={leagueName} onOpenMatchup={() => navigate('Matchup', { leagueId, leagueName })} move={heroDecision ? undefined : bestMove ? { text: bestMove.text, onPress: () => navigate('Matchup', bestMove.swap.out?.id && bestMove.swap.replacement?.id ? { leagueId, leagueName, plan: 'swap', out: bestMove.swap.out.id, in: bestMove.swap.replacement.id } : { leagueId, leagueName, plan: 'all' }) } : null} />
        </DismissibleModule>
      ) : matchupQuery.isError ? (
        <ErrorState compact title="Couldn't load your matchup" message={toUserErrorMessage(matchupQuery.error, 'Check your connection and try again.')} onRetry={() => void matchupQuery.refetch()} />
      ) : null}
      {matchupQuery.isError && matchupLine ? <RefreshFailedStrip onRetry={() => void matchupQuery.refetch()} testID="today-matchup-refresh-failed" /> : null}

      {/* Moves (the approved Today picture): the ranked decisions as photo cards, the top one first. At most three; "See all" is every league. */}
      {!matchupQuery.isPending && queue.all.length > 0 ? (
        <DismissibleModule leagueId={leagueId} id="hero" label="Moves">
          <TodayMoves
            decisions={queue.all}
            facts={moveFacts}
            bidLine={first?.bidLine ?? null}
            leagueId={leagueId}
            leagueName={leagueName}
            onOpen={(r) => navigate(r.name, r.params)}
            onSeeAll={() => navigate('Moves')}
          />
        </DismissibleModule>
      ) : null}

      <TodayLineupMeters rows={lineupRows} week={week} onSeeAll={() => navigate('Matchup', { leagueId, leagueName })} />

      {/* Everything below the moves and the lineup meters mounts after Today has painted (components/AfterFirstPaint). */}
      <AfterFirstPaint stage={1} settleMs={40} immediate={route.params?.focus === 'alerts'} minHeight={600}>
      <TodayScores games={scoreGames} week={week} onOpen={(g) => navigate('GameDetail', { game: g.game })} />

      <TodayStrength rings={strengthRings(profileQuery.data?.rooms, needsQuery.data?.needs_model)} outlook={outlookRows(teamRankings, matchup?.my_team?.roster_id)} leagueSize={teamRankings && teamRankings.length > 1 ? teamRankings.length : null} />

      <TodayOtherLeagues
        rows={otherLeagueRows(deskState.snapshot.glance, leagueId, Date.now())}
        onOpen={(row) => {
          void setLastLeague({ leagueId: row.id, leagueName: row.name });
          navigation.replace('Dashboard', { leagueId: row.id, leagueName: row.name, cameFrom: pushTrail(route.params.cameFrom, { leagueId, leagueName }, row.id) });
        }}
      />


      {/* Injury impact: same module and place as web's TodayHealthModule (above the switch prompt and the checklist). */}
      <TodayHealthModule snapshot={teamSnapshot} leagueId={leagueId} leagueName={leagueName} />

      <SwitchToFullToolsPrompt />

      {beginnerItems.length > 0 ? (
        <DismissibleModule leagueId={leagueId} id="beginner" label="this week's checklist">
          <BeginnerWeeklyCard items={beginnerItems} leagueId={leagueId} leagueName={leagueName} onNavigate={navigate} />
        </DismissibleModule>
      ) : null}

      {/* A few times a season: does the declared direction still fit? Server-decided,
          dismissible, once per moment (modules/direction_checkin.py). Same slot on web. */}
      <TradeDeadlineCard leagueId={leagueId} ideas={ideas} totalIdeas={tradeItems.length} onOpen={() => navigate('Trades', tradeHubRouteParams(leagueId, leagueName, tradeIdeaHeadlinePlayerId(idea)))} />

      <DirectionCheckinCard leagueId={leagueId} leagueName={leagueName} onNavigate={navigate} />

      {foldOverview ? null : overviewBlock}

      {/* First-run trial offer, after the person has seen their own Today
          briefing (paywall after connect). Dismissible; nothing is gated. */}
      <FirstValueOfferCard isPremium={entitlement?.is_premium === true} />

      {guillotine ? <GuillotineCard data={guillotine} /> : null}

      {/* Quiet restore line: only while something is dismissed (this session only). Easy to remove with DismissibleModule. */}
      <TodayRestoreLine leagueId={leagueId} />

      {/* Secondary modules stay collapsed behind "More" so the actionable ones
          above are reachable without scrolling past them. */}
      <DashboardMore>
        {foldOverview ? overviewBlock : null}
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
        <LeagueStandingStrips leagueId={leagueId} onNavigate={navigate} />
      </DashboardMore>

      {/* One-off prompts last: they never sit between the user and the first action. */}
      <CollegeFootballInterestPrompt />
      <PushPermissionPrompt leagueLoaded={!!session?.user?.id && !!dashboardData} />
      </AfterFirstPaint>
      </Animated.ScrollView>
      {belowFoldOpen ? <DeskRefresher /> : null}
      <TodayOfflinePill bottom={orbClearance} />
    </View>
  );
}

/** Refreshes the shared leagues-glance and live-games reads while Today is on screen (no polling). Renders nothing. */
function DeskRefresher() {
  useDeskRefresh(['glance', 'live'], { poll: false });
  return null;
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
        topic="today"
        info={{ glossary: ['starterStrength', 'benchStrength'] }}
        items={[
          {
            label: 'Starter Strength',
            icon: 'link-outline',
            iconColor: colors.success,
            value: snapshot.starter_rank != null ? formatRank(snapshot.starter_rank, !!snapshot.starter_rank_tied) : '—',
            fill: rankFill(snapshot.starter_rank, leagueSize),
          },
          {
            label: 'Bench Strength',
            icon: 'layers-outline',
            iconColor: colors.opportunity,
            value: snapshot.bench_rank != null ? formatRank(snapshot.bench_rank, !!snapshot.bench_rank_tied) : '—',
            fill: rankFill(snapshot.bench_rank, leagueSize),
          },
          {
            label: 'Injuries',
            icon: 'medkit-outline',
            iconColor: colors.danger,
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
  const gainColor = gain > 0 ? colors.successText : colors.textSecondary;
  const gainChipColor = gain > 0 ? colors.successMuted : gain < 0 ? colors.warningMuted : colors.backgroundElevated;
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
        {isNew ? <ToneBadge solid size="xs" label="NEW" color={colors.accent} textColor={colors.onAccent} style={{ marginLeft: spacing.xs }} /> : null}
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
        {isNew ? <ToneBadge solid size="xs" label="NEW" color={colors.accent} textColor={colors.onAccent} style={{ marginLeft: spacing.xs }} /> : null}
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
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 4, gap: rhythm.stack },
  head: { gap: rhythm.title },
  headLine: { textAlign: 'left' },
  // A headed group (Also today / This week) starts a section: rhythm.section under the card above it, which the content gap already supplies rhythm.stack of.
  sectionLead: { marginTop: rhythm.section - rhythm.stack },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    padding: spacing.xl,
  },
  disclaimer: { fontSize: FS.label, color: colors.textSecondary, marginBottom: spacing.lg, lineHeight: 18, textAlign: 'center' },
  standingStrips: { gap: spacing.md, marginTop: spacing.md },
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
  cardLabel: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.1 },
  cardHeadline: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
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
  meterLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.1 },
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
