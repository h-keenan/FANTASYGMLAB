import { AdpCredit } from './AdpLine';
import { useValuationLens } from '../context/ValuationLensContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutAnimation, Platform, StyleSheet, UIManager, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';

import AppText from './AppText';
import AwardsStrip from './AwardsStrip';
import { Button, ListRow, Surface } from './kit';
import { bioRows } from '../lib/playerHeroView';
import { listRowDivider } from '../lib/uiPrimitives';
import DecisionFitCard from './DecisionFitCard';
import MetricCard from './MetricCard';
import ModelRadarChart from './ModelRadarChart';
import PercentileExplorerSheet from './PercentileExplorerSheet';
import PlayerHero from './PlayerHero';
import { usePlayerLeagueActions } from './PlayerLeagueActions';
import ActionPills, { type ActionPill } from './ActionPills';
import FloatingFooter from './FloatingFooter';
import { LatestNewsSection } from './PlayerQuickViewNews';
import { DepthChartSection } from './PlayerDepthInjury';
import InjuryChip from './InjuryChip';
import InjuryPanel from './InjuryPanel';
import { injuryChipView, injuryPanelView } from '../lib/injuryChip';
import type { DepthChartData } from '../lib/playerDepthInjury';
import { useTabs } from './Tabs';
import { pqvBioForContext, pqvRealWorld } from '../lib/pqvContext';
import { rowsAsOf, simAsOfSeason } from '../lib/simAsOf';
import PlayerTrendsPanel from './PlayerTrendsPanel';
import SectionHeading from './SectionHeading';
import SkeletonBlock, { SkeletonChart } from './Skeleton';
import { SheetModal, SheetScrollView, SwipeDismissCard } from './SwipeDismissSheet';
import PlayerValueHistory from './PlayerValueHistory';
import { ratingHistoryCaption } from '../lib/valueHistoryPresentation';
import SubRatingRow from './SubRatingRow';
import { PlayerBadges } from './PlayerBadge';
import ToneBadge from './ToneBadge';
import { badgeFromInjury, badgeFromTag } from '../lib/playerBadges';
import SeasonStatsRows from './SeasonStatsRows';
import { HeadlineTiles } from './StatRows';
import UsageBlock from './UsageBlock';
import { byeTile, nextGameTile } from '../lib/playerPage';
import { headlineRows, withNextGame } from '../lib/statRows';
import ValuesCredit from './ValuesCredit';
import { useThemeMode } from '../context/ThemeModeContext';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { api } from '../lib/api';
import { injuryTone } from '../lib/injuryDisplay';
import { cleanInjuryLabel } from '../lib/playerAvailability';
import { getLastLeague } from '../lib/lastLeague';
import { closeOverlaysThen } from '../lib/afterOverlays';
import ErrorState from './ErrorState';
import { toUserErrorMessage } from '../lib/errorMessages';
import { getShowingTradesPane, isTradeAnalyzerRoute } from '../lib/tradeShortcuts';
import { type ExplorerPlayer } from '../lib/percentileExplorer';
import { overallRatingColor } from '../lib/percentile';
import { resolvePlayerTier } from '../lib/playerTier';
import InfoMark from './InfoMark';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { playerQuickViewHelpLines } from '../lib/beginnerScreenHelp';
import {
  fullProfileTarget,
  leagueScopedIdentity,
  stubPlayer,
  type QuickViewLeague,
  type QuickViewRequest,
} from '../lib/playerQuickView';
import { rankLine, rookieBadge, tierOpportunityMismatchCaption, opportunityUsageCaption, opportunityLabelTone } from '../lib/playerQuickViewPresentation';
import { queryKeys } from '../lib/queryKeys';
import { isOnWaiverList } from '../lib/waiverHighlight';
import { playerSubRatings } from '../lib/subRatings';
import { navigateInOpenTab, navigationRef } from '../navigation/navigationRef';
import { nextSheetSnap, orderPlayerSheetTabs, peekSheetHeight, type SheetSnap } from '../lib/playerAnatomy';
import { layout, radii, scrim, sheetHeight, spacing, type ThemeColors, FS } from '../theme';
import { SheetCloseButton } from './SheetChrome';
import { TapOutside } from './PopupBackdrop';

type ExplorerTarget = { key: string; label: string };

/** One web-PQV section: hairline top rule, small caps heading. */
function tagToneColor(tone: 'success' | 'accent' | 'warning' | 'danger' | 'muted', colors: ThemeColors): string {
  switch (tone) {
    case 'success':
      return colors.success;
    case 'accent':
      return colors.accent;
    case 'warning':
      return colors.warning;
    case 'danger':
      return colors.danger;
    default:
      return colors.textSecondary;
  }
}

export function Section({ title, icon, right, children }: { title: string; icon?: React.ComponentProps<typeof SectionHeading>['icon']; right?: React.ReactNode; children: React.ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.section}>
      <SectionHeading title={title} icon={icon} right={right} />
      {children}
    </View>
  );
}

/**
 * The one player quick view (owner, 2026-10-24): mirrors web-next's
 * PlayerQuickView, fed by the same GET /v1/players/{id}/quick-view. Opened
 * only through PlayerQuickViewContext. Works without a league (News): it then
 * shows league-independent fields only, and "Full profile" falls back to the
 * last-used league for navigation.
 */
function insideTradeAnalyzer(): boolean {
  if (!navigationRef.isReady()) return false;
  const route = navigationRef.getCurrentRoute();
  return isTradeAnalyzerRoute(route?.name, getShowingTradesPane());
}

/** The Fantasy Sim's own tab contents inside the Player Quick View (see `simSections`). */
export interface SimPqvSections {
  overview: React.ReactNode;
  /** A real NFL league: no market value exists, so the page draws no FantasyCalc credit. */
  noMarket?: boolean;
  /** The hero's letter-grade tile. Present in the sim: the numeric Player score ring, Value tile and overall / position ranks never show there. */
  heroGrade?: React.ReactNode;
  outlook?: React.ReactNode;
  scouting?: React.ReactNode;
  history?: React.ReactNode;
  /** The sim's own depth order at his position (undefined = still loading, null = not on a chart), drawn by the shared DepthChartSection. */
  depthChart?: DepthChartData | null;
  /** The two hero tiles shown in place of Value and Usage (the sim never shows the model's value). */
  heroTiles?: { label: string; value: string; note: string }[];
  /** Real-NFL record cut to the as-of season (career + game log), shown first in the Stats tab. */
  stats?: React.ReactNode;
  /** A Profile tab of the world's own (college prospect: recruiting, hometown). */
  profile?: React.ReactNode;
  /** College prospect header: the "Class of 2027 · 6'4" · 215 lb" line that replaces "Age N", and the school logo. */
  headerMeta?: { line: string; logo?: string | null };
}

/** A header tag as a badge glyph; the owner is the exception ("Your team" would draw a lone star on its own row, UI audit B10): it always reads as the labelled "Owner" cue. */
function headerBadge(tag: { key?: string; label?: string }) {
  const badge = badgeFromTag(tag);
  return tag.key === 'owner' && badge?.kind === 'yours' ? null : badge;
}

export default function PlayerQuickViewSheet({
  request,
  onClose,
  simOverlay,
  asOfSeason,
  simSections,
  customSections,
  remote: remoteProp = true,
}: {
  request: QuickViewRequest;
  onClose: () => void;
  /** Fantasy Sim: game-specific sections rendered right under the hero (mirrors web PlayerQuickView). Omit everywhere else. */
  simOverlay?: React.ReactNode;
  /** Fantasy Sim only: the last fully finished real season at the sim's start (lib/simAsOf.ts). Real season stats and awards are cut to it; current usage / trend / value-history never show. */
  asOfSeason?: number;
  /** Fantasy Sim, split by tab (preferred): the game's own Overview, Outlook, Scouting and History. Present = the sim's world. */
  simSections?: SimPqvSections;
  /** A player who is not an NFL player (a college prospect): the same shell, every tab the caller's own, nothing real-NFL. Same slots as `simSections`; use with `remote={false}`. */
  customSections?: SimPqvSections;
  /** false for a synthetic sim player with no real data behind the id: same layout, no remote fetches. */
  remote?: boolean;
}) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { openPlayer } = usePlayerQuickView();
  // Fantasy Sim: the overlay marks the game's own world. No real news, real injury / availability notes or real bye here.
  const sim: SimPqvSections | null = simSections ?? customSections ?? (simOverlay != null ? { overview: simOverlay } : null);
  const isSim = sim != null;
  const realWorld = pqvRealWorld(isSim);
  const { player } = request;
  // The sim's own ids (generated rookies, DEF-<TEAM>, fixtures) are not Sleeper ids: they never hit the real endpoints.
  const remote = remoteProp && (!isSim || /^\d+$/.test(player.player_id));
  const [explorer, setExplorer] = useState<ExplorerTarget | null>(null);
  const cancelLeave = useRef<(() => void) | null>(null);
  // Not cancelled on unmount: closing the pop-ups unmounts this sheet, and the navigation it queued must still happen.
  const scoped = leagueScopedIdentity(request);

  // The league the pop-up was opened from: points per game follow that league's scoring. Never for a game inside the Sim.
  const statsLeagueId = isSim ? null : (request.league?.leagueId ?? null);
  const detailQuery = useQuery({
    queryKey: queryKeys.playerQuickViewInLeague(player.player_id, statsLeagueId),
    queryFn: () => api.getPlayerQuickView(player.player_id, statsLeagueId),
    enabled: remote,
  });
  // The next game tile; without it the tile falls back to the bye week, or is simply not there.
  const showNextGame = remote && !isSim;
  const scheduleQuery = useQuery({
    queryKey: queryKeys.playerSchedule(player.player_id, statsLeagueId),
    queryFn: () => api.getPlayerSchedule(player.player_id, statsLeagueId),
    enabled: showNextGame,
    retry: false,
  });
  const awardsQuery = useQuery({
    queryKey: [...queryKeys.playerQuickView(player.player_id), 'awards'],
    queryFn: () => api.getPlayerAwards(player.player_id),
    staleTime: 5 * 60 * 1000,
    enabled: remote,
  });

  // Value history (daily rating snapshots) is lazy and never gates the sheet.
  const historyQuery = useQuery({
    queryKey: queryKeys.playerRatingHistory(player.player_id),
    queryFn: () => api.getPlayerRatingHistory(player.player_id),
    enabled: remote,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });

  // News is lazy and independent: it starts together with the quick view (it needs only the player id, as on web)
  // and never gates the sheet.
  const newsQuery = useQuery({
    queryKey: [...queryKeys.playerQuickView(player.player_id), 'news'],
    queryFn: () => api.getPlayerNews(player.player_id, 3, { groupDuplicates: true }),
    enabled: remote && realWorld.fetchNews,
    staleTime: 2 * 60 * 1000,
  });
  const newsLoading = detailQuery.isSuccess && realWorld.fetchNews && newsQuery.isPending;

  // Depth chart + injury history: lazy and independent like news (never gate the sheet); a failure renders nothing.
  const depthQuery = useQuery({
    queryKey: [...queryKeys.playerQuickView(player.player_id), 'depth-chart'],
    queryFn: () => api.getPlayerDepthChart(player.player_id),
    enabled: remote && realWorld.fetchDepthChart,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  const injuryQuery = useQuery({
    queryKey: [...queryKeys.playerQuickView(player.player_id), 'injury-history'],
    queryFn: () => api.getPlayerInjuryHistory(player.player_id),
    enabled: remote && realWorld.fetchInjuryHistory,
    staleTime: 10 * 60 * 1000,
    retry: false,
  });
  // undefined = loading, null = failed/none.
  const depthChart = depthQuery.isPending ? undefined : depthQuery.data?.ok ? depthQuery.data : null;
  const injuryRecord = injuryQuery.isPending ? undefined : injuryQuery.data?.ok ? injuryQuery.data : null;

  // "View on Waivers" only when this player really is on the league's waiver
  // list. Same query key/fn Dashboard uses, so the cache is shared.
  const waiverLeagueId = request.league?.leagueId ?? null;
  // The same Value view as the screen this sheet was opened from: one lens per league, shared by every screen.
  const { lens: waiverLens, lensReady: waiverLensReady } = useValuationLens(waiverLeagueId ?? '');
  const waiversQuery = useQuery({
    queryKey: queryKeys.waivers(waiverLeagueId ?? '', waiverLens),
    queryFn: () => api.getLeagueWaivers(waiverLeagueId as string, { lens: waiverLens }),
    enabled: !!waiverLeagueId && waiverLensReady && request.sourceLabel !== 'Waivers',
    staleTime: 2 * 60 * 1000,
  });
  const waiversData = waiversQuery.data ?? null;
  const onWaivers =
    !!request.league &&
    !!waiversData &&
    isOnWaiverList(player.player_id, {
      priorityAdds: waiversData.priority_adds ?? [],
      stashCandidates: waiversData.stash_candidates ?? [],
      watchlistCandidates: waiversData.watchlist_candidates ?? [],
      faabTargets: waiversData.faab_targets ?? [],
      players: waiversData.players ?? [],
      idpPlayers: waiversData.idp_players ?? [],
      isPremium: waiversData.entitlement?.is_premium ?? true,
    });

  const [fallback, setFallback] = useState<QuickViewLeague | null>(null);
  useEffect(() => {
    if (request.league || !remote) return;
    let cancelled = false;
    void getLastLeague().then((last) => {
      if (!cancelled && last) setFallback({ leagueId: last.leagueId, leagueName: last.leagueName });
    });
    return () => {
      cancelled = true;
    };
  }, [request.league, remote]);

  const detail = detailQuery.data ?? null;
  const resolved = detail?.identity ?? null;
  // Fantasy Sim "as-of" cut: only seasons up to the sim's start; nothing current (usage trend / profile, value history).
  const asOf = isSim ? (asOfSeason ?? simAsOfSeason(null)) : null;
  const stats = detail?.stats ? (asOf != null ? { ...detail.stats, seasons: rowsAsOf(detail.stats.seasons, asOf) } : detail.stats) : null;
  const model = detail?.model ? (asOf != null ? { ...detail.model, usage_trend: null, usage_profile: null } : detail.model) : null;
  const bio = detail?.bio ?? null;
  const allAwards = awardsQuery.data?.ok ? awardsQuery.data.awards : [];
  const awards = asOf != null ? rowsAsOf(allAwards, asOf) : allAwards;

  const name = player.name || resolved?.name || `Player ${player.player_id}`;
  const position = player.position || resolved?.position || null;
  const team = player.team || resolved?.team || null;
  const age = player.age ?? resolved?.age ?? null;
  // Fantasy Sim: no numeric rating of any kind (the grade tile replaces the ring); the real world's score, value and ranks never show.
  const overallRating = isSim ? null : (player.overall_rating ?? stats?.overall_rating ?? resolved?.overall_rating ?? null);
  // The server's availability block wins; the row's raw status only drives
  // the chip (with a clean label) until it arrives.
  const availability = realWorld.showAvailability ? (resolved?.availability ?? null) : null;
  const injury = availability ? null : cleanInjuryLabel(player.injury_status);
  // ONE injury chip beside the name (red / yellow) that opens ONE panel (replaces the availability block and the Injury history card).
  const [injuryOpen, setInjuryOpen] = useState(false);
  const chip = injuryChipView({
    status: availability?.status ?? player.injury_status,
    bodyPart: availability?.body_part ?? injuryRecord?.current?.body_part,
    expectedReturn: injuryRecord?.ok ? injuryRecord.current_season_snapshots?.expected_return : null,
  });
  const injuryPanel =
    chip && !isSim && remote
      ? injuryPanelView({ chip, bodyPart: availability?.body_part, report: availability?.report, record: injuryRecord, news: newsQuery.data?.injury_item ?? null })
      : null;
  const target = fullProfileTarget(request, fallback);
  // League-less opens (News) borrow the last-used league for the trade
  // shortcuts too, same as Full Profile; none known means no actions.
  const actionsLeague = request.league ?? fallback;
  const loading = remote && detailQuery.isPending;
  // What a remote tab shows instead of its content while the detail loads or when it failed (null = show the content).
  const headline = withNextGame(
    headlineRows(stats ?? null, detail?.model?.usage_profile, detail?.league_ppg),
    showNextGame ? (nextGameTile(scheduleQuery.data?.weeks ?? null, resolved?.bye_week ?? null) ?? byeTile(resolved?.bye_week ?? null)) : null,
  );
  const bodyGate: React.ReactNode | null = loading ? (
    <View style={styles.body}>
      <SkeletonBlock height={64} />
      <SkeletonChart />
      <SkeletonBlock height={90} />
      <SkeletonBlock height={90} />
    </View>
  ) : !remote || (isSim && (detailQuery.isError || !detail)) ? null : detailQuery.isError || !detail ? ( // a sim player's own tabs stand alone: the real record is a bonus there
    <ErrorState compact title="Couldn't load this player's detail" message={toUserErrorMessage(detailQuery.error, "This player's detail did not load.")} onRetry={() => void detailQuery.refetch()} />
  ) : null;

  // Leaving for another page: close EVERY pop-up (this one and any it was opened from), wait until they are gone, then navigate.
  // Closing only this sheet un-hid the one under it while the page changed, which froze iOS (lib/afterOverlays.ts).
  const leaveQuickView = (go: () => void) => {
    setExplorer(null);
    cancelLeave.current?.();
    cancelLeave.current = closeOverlaysThen(() => {
      cancelLeave.current = null;
      if (navigationRef.isReady()) go();
    });
  };

  const openWaivers = () => {
    const league = request.league;
    if (!league) return;
    leaveQuickView(() => navigateInOpenTab('Waivers', { leagueId: league.leagueId, leagueName: league.leagueName, playerId: player.player_id }));
  };

  const openExplorerPlayer = (other: ExplorerPlayer) => {
    setExplorer(null);
    openPlayer(
      stubPlayer({ player_id: other.player_id, name: other.name, position: other.position, team: other.team || null }),
      { leagueId: request.league?.leagueId, leagueName: request.league?.leagueName, sourceLabel: 'Percentile Explorer' },
    );
  };

  const openPlayerNews = () => {
    // With a league the full profile can open, so land on its News tab;
    // otherwise fall back to the player-filtered News screen.
    leaveQuickView(() => {
      if (target) navigateInOpenTab('PlayerDetail', { ...target, initialTab: 'news' });
      else navigateInOpenTab('News', { playerId: player.player_id, playerName: name });
    });
  };

  const openFullProfile = () => {
    if (!target) return;
    leaveQuickView(() => navigateInOpenTab('PlayerDetail', target));
  };

  // Same destination as web's "Compare this player": the compare page with this player on one side.
  const openCompare = () => {
    if (!target) return;
    leaveQuickView(() => navigateInOpenTab('PlayerCompare', target));
  };

  // The league actions (trade shortcuts, Watchlist): drawn as the Watch pill, the footer's main button and quiet buttons at the end.
  const leagueActions = usePlayerLeagueActions({
    player,
    leagueId: actionsLeague && remote ? actionsLeague.leagueId : '',
    leagueName: actionsLeague?.leagueName ?? '',
    onNavigate: leaveQuickView,
    hideAddToTrade: insideTradeAnalyzer(),
  });
  const pills: ActionPill[] = [
    ...(leagueActions.watch
      ? [{ key: 'watch', label: 'Watch', icon: 'eye' as const, onPress: leagueActions.watch.toggle, disabled: leagueActions.watch.busy, pressed: leagueActions.watch.watching }]
      : []),
    ...(target && remote
      ? [
          { key: 'compare', label: 'Compare', icon: 'compare' as const, onPress: openCompare },
          { key: 'full', label: 'Full page', icon: 'expand' as const, onPress: openFullProfile },
        ]
      : []),
  ];
  // The ONE main action: View on Waivers for a player on the waiver list, else the first trade action. The rest stay as quiet buttons.
  const mainAction = onWaivers
    ? { label: 'View on Waivers', accessibilityLabel: 'View on Waivers', onPress: openWaivers }
    : leagueActions.trade[0] ?? null;
  const extraActions = onWaivers ? leagueActions.trade : leagueActions.trade.slice(1);
  const [footerHeight, setFooterHeight] = useState(0);

  const shownBio = bio ? pqvBioForContext(bio, isSim) : null;
  const bioRowList = shownBio ? bioRows(shownBio) : [];

  const tierIdentity = resolvePlayerTier(scoped.tier, isDark);
  const helpCopy = useExperienceCopy();
  const helpLines = playerQuickViewHelpLines(helpCopy, {
    value: !isSim && (player.score ?? resolved?.value_score ?? null) != null,
    overall: overallRating != null,
    tier: Boolean(scoped.tier),
  });
  const mismatch = tierOpportunityMismatchCaption(scoped.tier, scoped.opportunityLabel);
  const usageCaption = opportunityUsageCaption(scoped.opportunityLabel, model?.usage_trend ?? null);
  const ranks = isSim ? null : rankLine(position, scoped.overallRank, scoped.positionRank);
  const subRatings = model ? playerSubRatings(model) : [];
  const hasSubRatings = subRatings.some((item) => item.rating != null);
  const headerTags = request.tags ?? [];
  const showSignals = !!scoped.opportunityLabel || (!!injury && !chip) || headerTags.length > 0;

  // Peek sheet (coridian_ pick 1b): opens at half height, drag the grip up (or tap it) for full; pills never move it.
  const [snap, setSnapRaw] = useState<SheetSnap>('peek');
  // Peek -> full animates the header (avatar, tiles) with a layout animation; nothing jumps. Peek height is computed from the
  // content (compact header + pill row + one content line, lib/playerAnatomy peekSheetHeight), with a 65% first-paint fallback = PEEK_MIN_FRAC (no jump).
  const setSnap = (next: SheetSnap) => {
    if (next === snap) return; // nothing changes, nothing is armed
    if (Platform.OS === 'android') UIManager.setLayoutAnimationEnabledExperimental?.(true);
    LayoutAnimation.configureNext(LayoutAnimation.create(240, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    setSnapRaw(next);
  };
  const { height: windowH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [tabsBottom, setTabsBottom] = useState<number | null>(null); // pill row's bottom edge from the sheet top, compact header showing
  const peekPx = tabsBottom == null ? null : peekSheetHeight({ anchorBottom: tabsBottom, viewportH: windowH, bottomInset: insets.bottom });
  const gripStart = useRef<{ y: number; t: number } | null>(null);

  const pqvTabs = useTabs({
    id: 'pqv',
    settled: !loading,
    resetKey: player.player_id,
    tabs: orderPlayerSheetTabs([
    {
      key: 'overview',
      label: 'Overview',
      render: () => (
        <>
          {sim?.overview ?? null}
          {isSim && realWorld.showDepthChart && sim?.depthChart !== undefined ? <DepthChartSection chart={sim.depthChart} idPrefix="simpqv" /> : null}
          {bodyGate ?? (
            <View style={styles.body}>
              {model?.decision_fit_narrative ? <DecisionFitCard narrative={model.decision_fit_narrative} /> : null}
              <HeadlineTiles rows={headline} onExplore={setExplorer} />
            </View>
          )}
          {detail && remote && realWorld.showNews ? (
            <LatestNewsSection
              items={newsQuery.data ? newsQuery.data.items : null}
              loading={newsLoading}
              onSeeAll={openPlayerNews}
              hideItem={injuryPanel ? newsQuery.data?.injury_item ?? null : null}
            />
          ) : null}
          {!isSim && detail && remote && realWorld.showDepthChart ? <DepthChartSection chart={depthChart} /> : null}
        </>
      ),
    },
    ...(sim?.outlook || (remote && !isSim)
      ? [
          {
            key: 'outlook',
            label: 'Outlook',
            render: () => (
              <View style={styles.body}>
                {sim?.outlook ?? null}
                {!isSim
                  ? (bodyGate ?? (
                      <View style={styles.section}>
                        <PlayerTrendsPanel playerId={player.player_id} yearsInLeague={bio?.years_in_league ?? null} />
                      </View>
                    ))
                  : null}
              </View>
            ),
          },
        ]
      : []),
    ...(remote || sim?.stats
      ? [
          {
            key: 'stats',
            label: 'Stats',
            render: () =>
              (remote ? bodyGate : null) ?? (
                <View style={styles.body}>
                  {sim?.stats ?? null}
                  {!remote ? null : <>
                  <UsageBlock profile={model?.usage_profile} position={stats?.position ?? player.position} onExplore={setExplorer} />
                  <SeasonStatsRows stats={stats ?? null} usageProfile={model?.usage_profile} onExplore={setExplorer} headlineLabels={[]} />
                  {stats && stats.college.length > 0 ? (
                    <View style={styles.section}>
                      <SectionHeading title="College" />
                      <View style={styles.tileGrid}>
                        {stats.college.map((item) => (
                          <MetricCard key={item.label} label={item.label} value={item.value || null} percentile={item.percentile ?? null} />
                        ))}
                      </View>
                    </View>
                  ) : null}
                  </>}
                </View>
              ),
          },
        ]
      : []),
    ...(remote || sim?.profile
      ? [
          {
            key: 'profile',
            label: 'Profile',
            render: () =>
              !remote ? <View style={styles.body}>{sim?.profile ?? null}</View> : bodyGate ?? (
                <View style={styles.body}>
                  {sim?.profile ?? null}
                  {awards.length > 0 ? (
                    <Section title="Awards">
                      <AwardsStrip awards={awards} />
                    </Section>
                  ) : null}
                  {detail?.adp && detail.adp.adp != null ? (
                    <Section title="Market ADP">
                      <AppText style={styles.adpLine}>
                        {detail.adp.label} {detail.adp.adp.toFixed(1)}
                        {detail.adp.our_rank != null ? ` · our rank ${detail.adp.our_rank}` : ''}
                        {detail.adp.verdict && detail.adp.read ? ` · ${detail.adp.read}` : ''}
                      </AppText>
                      {detail.adp.source ? <AdpCredit asOf={detail.adp.source.as_of} style={styles.adpLine} /> : null}
                    </Section>
                  ) : null}
                  {bioRowList.length > 0 ? (
                    <Section title="Bio">
                      <Surface padding="none">
                        {bioRowList.map((row, index) => (
                          <ListRow key={row.label} title={row.label} value={row.value} divider={listRowDivider(index, bioRowList.length)} />
                        ))}
                      </Surface>
                    </Section>
                  ) : null}
                </View>
              ),
          },
        ]
      : []),
    ...(sim?.scouting ? [{ key: 'scouting', label: 'Scouting', render: () => <>{sim.scouting}</> }] : []),
    ...(sim?.history ? [{ key: 'history', label: 'History', render: () => <>{sim.history}</> }] : []),
    ]),
  });

  return (
    <>
    <SheetModal visible transparent animationType="fade" onRequestClose={explorer ? () => setExplorer(null) : onClose}>
      <TapOutside style={styles.backdrop} onPress={onClose}>
        <SwipeDismissCard style={[styles.sheet, snap === 'peek' ? (peekPx != null ? { minHeight: peekPx, maxHeight: peekPx } : styles.sheetPeek) : styles.sheetFull]} showHandle={false} onDismiss={onClose} testID="player-quick-view">
          <View
            style={styles.grip}
            accessible
            accessibilityRole="button"
            accessibilityLabel={snap === 'peek' ? 'Expand player sheet' : 'Shrink player sheet'}
            onStartShouldSetResponder={() => true}
            onResponderGrant={(e) => {
              gripStart.current = { y: e.nativeEvent.pageY, t: Date.now() };
            }}
            onResponderRelease={(e) => {
              const start = gripStart.current;
              gripStart.current = null;
              if (!start) return;
              const dy = e.nativeEvent.pageY - start.y;
              const next = Math.abs(dy) < 6 ? (snap === 'peek' ? 'full' : 'peek') : nextSheetSnap(snap, dy, dy / Math.max(1, Date.now() - start.t));
              if (next !== snap) setSnap(next);
            }}
          >
            <View style={styles.gripBar} />
          </View>
          {/* Help mark and close sit on the name row at the sheet's right padding; no label row of their own. */}
          <View style={styles.topActions} pointerEvents="box-none">
            {helpLines.some(Boolean) && helpCopy.showsHelp ? (
              <View style={styles.actionCell} pointerEvents="box-none">
                <View style={styles.actionBacking} pointerEvents="none" />
                <InfoMark label={isSim ? 'Overall and Tier' : 'Value, Overall and Tier'} beginnerOnly lines={helpLines} />
              </View>
            ) : null}
            <View style={styles.actionCell} pointerEvents="box-none">
              <View style={styles.actionBacking} pointerEvents="none" />
            <SheetCloseButton label="Close" onClose={onClose} />
            </View>
          </View>
          <SheetScrollView contentContainerStyle={[styles.content, mainAction ? { paddingBottom: footerHeight } : null]} showsVerticalScrollIndicator={false}>
            <PlayerHero
              flat
              compact={snap === 'peek'}
              reserveRight={layout.touchMin * 2 + spacing.sm}
              playerId={player.player_id}
              avatarId={remote ? player.player_id : null}
              tier={scoped.tier}
              tierLabel={scoped.tier ? tierIdentity.semanticLabel : null}
              tierColor={tierIdentity.color}
              name={name}
              position={position}
              team={team}
              age={age}
              score={isSim ? null : (player.score ?? resolved?.value_score ?? null)}
              gradeTile={isSim ? (sim?.heroGrade ?? null) : null}
              valueNote={request.valueNote ?? resolved?.value_note}
              valueLabel={request.valueLabel ?? null}
              byeWeek={realWorld.showBye ? (resolved?.bye_week ?? null) : null}
              onByeThisWeek={realWorld.showBye ? (resolved?.on_bye_this_week ?? false) : false}
              unavailable={availability?.unavailable ?? false}
              nameAccessory={chip ? <InjuryChip chip={chip} expanded={injuryOpen} onToggle={injuryPanel ? () => setInjuryOpen((open) => !open) : undefined} /> : null}
              rookie={rookieBadge(bio)}
              overallRating={overallRating}
              ringColor={overallRating != null ? overallRatingColor(overallRating, colors) : colors.accent}
              usageTrend={model?.usage_trend ?? null}
              simTiles={sim?.heroTiles ?? null}
              metaLine={sim?.headerMeta?.line ?? null}
              teamLogo={sim?.headerMeta?.logo ?? null}
              usageLoading={loading}
              usageLocked={model?.usage_profile?.gated === true}
              valueChart={asOf == null && historyQuery.data && ratingHistoryCaption(historyQuery.data) ? <PlayerValueHistory history={historyQuery.data} /> : null}
              ovrChart={
                hasSubRatings && !isSim ? (
                  <>
                    <ModelRadarChart ratings={subRatings} />
                    {subRatings.every((item) => item.rating != null) ? null : <SubRatingRow ratings={subRatings} size="md" />}
                  </>
                ) : null
              }
            >
              {injuryPanel ? <InjuryPanel view={injuryPanel} open={injuryOpen} /> : null}
              {ranks || (realWorld.showDepthChartNote && model?.depth_chart_note) ? (
                <AppText style={styles.rankLine}>
                  {[ranks, realWorld.showDepthChartNote ? model?.depth_chart_note : null].filter(Boolean).join(' · ')}
                </AppText>
              ) : null}
              {showSignals ? (
                <View style={styles.signalRow}>
                  {scoped.opportunityLabel ? (
                    <ToneBadge label={scoped.opportunityLabel} color={tagToneColor(opportunityLabelTone(scoped.opportunityLabel), colors)} size="xs" />
                  ) : null}
                  {headerTags.length > 0 ? (
                    <>
                      <PlayerBadges badges={headerTags.map((tag) => headerBadge(tag))} max={6} showDetail />
                      {headerTags.filter((tag) => !headerBadge(tag)).map((tag) =>
                        tag.key === 'owner' ? (
                          <View key={tag.key} style={styles.ownerTag} accessibilityLabel={`Owner: ${tag.label}`}>
                            <AppText style={styles.ownerLabel}>OWNER</AppText>
                            <ToneBadge label={tag.label} color={tagToneColor(tag.tone, colors)} size="xs" shrink />
                          </View>
                        ) : (
                          <ToneBadge key={tag.key} label={tag.label} color={tagToneColor(tag.tone, colors)} size="xs" shrink />
                        ),
                      )}
                    </>
                  ) : injury && !chip ? (
                    badgeFromInjury(injury) ? (
                      <PlayerBadges badges={[{ kind: badgeFromInjury(injury)!, detail: injury }]} showDetail />
                    ) : (
                      <ToneBadge
                        label={`Health: ${injury}`}
                        color={injuryTone(player.injury_status) === 'danger' ? colors.danger : colors.warning}
                        size="xs"
                      />
                    )
                  ) : null}
                </View>
              ) : null}
              {mismatch && snap === 'full' ? <AppText style={styles.note}>{mismatch}</AppText> : null}
              {usageCaption && snap === 'full' ? <AppText style={styles.note}>{usageCaption}</AppText> : null}
            </PlayerHero>

            {pills.length > 0 ? (
              <View style={styles.pillRow}>
                <ActionPills pills={pills} />
              </View>
            ) : null}

            {/* Tab strip (not pinned; see styles.stickyTabs). */}
            <View
              style={styles.stickyTabs}
              onLayout={(e) => {
                if (snap !== 'peek') return;
                const { y, height } = e.nativeEvent.layout;
                const next = Math.round(24 + y + height); // 24 = grip row above the scroller
                // Taken once, as the sheet opens: header content that arrives later (tags, injury, news) must not resize an open sheet.
                setTabsBottom((cur) => cur ?? next);
              }}
            >{pqvTabs.bar}</View>
            {pqvTabs.panel}

            {/* Quiet buttons for the other trade actions (web .pqv-actions); the main action is the floating footer. */}
            {extraActions.length > 0 ? (
              <View style={styles.actions}>
                <View style={styles.actionButtons}>
                  {extraActions.map((a) => (
                    <Button key={a.key} label={a.label} variant="secondary" size="sm" onPress={a.onPress} accessibilityLabel={a.accessibilityLabel} style={styles.actionButton} />
                  ))}
                </View>
              </View>
            ) : null}
            {customSections || sim?.noMarket ? null : <ValuesCredit freshness={['values', 'injuries']} />}
          </SheetScrollView>
          {mainAction ? (
            <FloatingFooter note={onWaivers ? 'Free agent in your league' : null} noteTone="ok" fade={colors.sheetBacking} onHeight={setFooterHeight}>
              <Button label={mainAction.label} accessibilityLabel={mainAction.accessibilityLabel} onPress={mainAction.onPress} />
            </FloatingFooter>
          ) : null}
        </SwipeDismissCard>
      </TapOutside>
      {explorer ? (
        <PercentileExplorerSheet
          playerId={player.player_id}
          statKey={explorer.key}
          statLabel={explorer.label}
          leagueId={request.league?.leagueId ?? fallback?.leagueId ?? null}
          onClose={() => setExplorer(null)}
          onOpenPlayer={openExplorerPlayer}
        />
      ) : null}
    </SheetModal>
    {/* A sibling of the SheetModal, never a child: opening it hides the quick view's Modal, and a Modal hides by unmounting its children, which would unmount (then remount, then reopen) this sheet in a loop. */}
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Sheet fill is `surface`, not `backgroundElevated`: the elevated tier is
    // #3d4248 in dark (web --color-surface-raised, meant for small raised
    // controls), which painted the whole sheet a flat mid-gray lighter than
    // the near-black app. `surface` keeps the card tiers inside it readable.
    backdrop: { flex: 1, backgroundColor: scrim, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      minHeight: sheetHeight.min,
      maxHeight: sheetHeight.max,
    },
    sheetPeek: { minHeight: '88%', maxHeight: '88%' },
    sheetFull: { minHeight: '94%', maxHeight: '94%' },
    ownerTag: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
    ownerLabel: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    grip: { height: 24, alignItems: 'center', justifyContent: 'center' },
    gripBar: { width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong },
    // No fill: an opaque strip read as a separate box on the glass sheet ("still has that rectangle above and
    // around the tabs", coridian_ 2026-11-16). The strip is therefore not pinned either, so nothing scrolls under it.
    stickyTabs: { paddingVertical: spacing.xs },
    // The grab strip above already gives the top breathing room, so content starts right under it.
    content: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.xxl, gap: spacing.sm },
    topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: layout.touchMin },
    // 22 = grip row (24) + content top (4) - 6: the 44pt targets centre on the name row (the header has no card around it).
    topActions: { position: 'absolute', top: 22, right: spacing.lg, zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    // The two buttons float over scrolling content: each gets the header button's round opaque backing (a 32 disc in its 44 cell), so text never shows through them.
    actionCell: { width: layout.touchMin, height: layout.touchMin, alignItems: 'center', justifyContent: 'center' },
    actionBacking: { position: 'absolute', width: layout.roundButton, height: layout.roundButton, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardBorder },
    kicker: { flex: 1, fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.1, color: colors.textTertiary },
    rankLine: { fontSize: FS.bodySm, lineHeight: 20, fontWeight: '600', color: colors.textSecondary },
    note: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    signalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    body: { gap: spacing.lg },
    section: { gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.md },
    statGroup: { gap: spacing.xs },
    groupTitle: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    adpLine: { fontSize: FS.label, color: colors.textSecondary },
    actionButtons: { flexDirection: 'row', gap: spacing.sm },
    actionButton: { flex: 1 },
    pillRow: { marginTop: spacing.sm },
    actions: {
      gap: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      paddingTop: spacing.md,
    },
  });
}
