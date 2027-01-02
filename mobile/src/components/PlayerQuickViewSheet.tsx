import { AdpCredit } from './AdpLine';
import { useValuationLens } from '../context/ValuationLensContext';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutAnimation, Platform, StyleSheet, UIManager, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';

import AppText from './AppText';
import AwardsStrip from './AwardsStrip';
import { Button, ListRow, Surface } from './kit';
import { Icon } from './Icon';
import Menu, { type MenuItem } from './Menu';
import { bioRows } from '../lib/playerHeroView';
import { listRowDivider } from '../lib/uiPrimitives';
import MetricCard from './MetricCard';
import ModelRadarChart from './ModelRadarChart';
import PercentileExplorerSheet from './PercentileExplorerSheet';
import PlayerQuickTop, { type QuickTopNumber } from './PlayerQuickTop';
import { PlayerQuickDetails, PlayerQuickOverviewHead, PlayerQuickUsageRow } from './PlayerQuickOverviewHead';
import { usePlayerLeagueActions } from './PlayerLeagueActions';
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
import { PlayerBadge, PlayerBadges, SymbolKeyTap } from './PlayerBadge';
import ToneBadge from './ToneBadge';
import { badgeFromInjury, badgeFromTag } from '../lib/playerBadges';
import SeasonStatsRows from './SeasonStatsRows';
import { HeadlineTiles } from './StatRows';
import UsageBlock from './UsageBlock';
import { headlineRows } from '../lib/statRows';
import { nextGameNumber, overviewFacts, projectedNumber, quickAdvice, roleAfterTier, valueLabelWithRank } from '../lib/playerQuickTop';
import ValuesCredit from './ValuesCredit';
import { useThemeMode } from '../context/ThemeModeContext';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { api } from '../lib/api';
import { injuryTone } from '../lib/injuryDisplay';
import { byePillText, cleanInjuryLabel } from '../lib/playerAvailability';
import { getLastLeague } from '../lib/lastLeague';
import { closeOverlaysThen } from '../lib/afterOverlays';
import ErrorState from './ErrorState';
import { toUserErrorMessage } from '../lib/errorMessages';
import { getShowingTradesPane, isTradeAnalyzerRoute } from '../lib/tradeShortcuts';
import { type ExplorerPlayer } from '../lib/percentileExplorer';
import { overallRatingColor } from '../lib/percentile';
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
import { sentenceCase } from '../lib/usageTrendPresentation';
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

export function Section({ title, icon, info, right, children }: { title: string; icon?: React.ComponentProps<typeof SectionHeading>['icon']; info?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.section}>
      <SectionHeading title={title} icon={icon} info={info} right={right} />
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
  /** The ring's letter grade (a ring, like the player score ring). Present in the sim: the numeric Player score ring, Value tile and overall / position ranks never show there. */
  heroGrade?: React.ReactNode;
  /** The one advice sentence under the numbers (the Sim builds it from its own answer); null or absent = no sentence. */
  advice?: string | null;
  /** The action row's buttons in place of the main action, Compare and "..." (the Sim: Add to trade, Put on the block). */
  actions?: React.ReactNode;
  outlook?: React.ReactNode;
  scouting?: React.ReactNode;
  history?: React.ReactNode;
  /** The sim's own depth order at his position (undefined = still loading, null = not on a chart), drawn by the shared DepthChartSection. */
  depthChart?: DepthChartData | null;
  /** The numbers shown in place of Value, next game and Projected (the sim: this week, rest of season, ADP; the sim never shows the model's value). */
  heroTiles?: { label: string; value: string; note: string; caption?: string }[];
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
  const { colors } = useThemeMode();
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
  // The next game moved to the top (the numbers row), so the Overview's headline tiles no longer repeat it.
  const headline = headlineRows(stats ?? null, detail?.model?.usage_profile, detail?.league_ppg);
  const bodyGate: React.ReactNode | null = loading ? (
    <View style={styles.body}>
      <SkeletonBlock height={64} />
      <SkeletonChart />
      <SkeletonBlock height={90} />
      <SkeletonBlock height={90} />
    </View>
  ) : !remote || (isSim && (detailQuery.isError || !detail)) ? null : detailQuery.isError || !detail ? ( // a sim player's own tabs stand alone: the real record is a bonus there
    <ErrorState compact title="This player's detail didn't load" message={toUserErrorMessage(detailQuery.error, "This player's detail did not load.")} onRetry={() => void detailQuery.refetch()} />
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
  // The ONE main action: View on Waivers for a player on the waiver list, else the first trade action. The rest go in the "..." menu.
  const mainAction = onWaivers
    ? { label: 'View on Waivers', accessibilityLabel: 'View on Waivers', onPress: openWaivers }
    : leagueActions.trade[0] ?? null;
  const extraActions = onWaivers ? leagueActions.trade : leagueActions.trade.slice(1);
  const menuItems: MenuItem[] = [
    ...(target && remote ? [{ key: 'full', label: 'Full page', icon: 'expand' as const, onSelect: openFullProfile }] : []),
    ...extraActions.map((a): MenuItem => ({ key: a.key, label: a.label, icon: 'swap', onSelect: a.onPress })),
    ...(leagueActions.watch
      ? [{ key: 'watch', label: leagueActions.watch.watching ? 'Remove from Watchlist' : 'Add to Watchlist', icon: leagueActions.watch.watching ? ('star-filled' as const) : ('star' as const), onSelect: leagueActions.watch.toggle, disabled: leagueActions.watch.busy }]
      : []),
  ];

  const shownBio = bio ? pqvBioForContext(bio, isSim) : null;
  const bioRowList = shownBio ? bioRows(shownBio) : [];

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
  // ---- The top: the three numbers, the one sentence, the action row (design A; twin of web PlayerQuickView) ----
  const score = isSim ? null : (player.score ?? resolved?.value_score ?? null);
  const valueWord = request.valueLabel ?? 'Value';
  const byeWeek = realWorld.showBye ? (resolved?.bye_week ?? null) : null;
  const spokenNumber = (label: string, value: string, sub: string | null) => `${label}: ${value === '—' ? 'none yet' : value}${sub ? `, ${sub}` : ''}`;
  let numbers: QuickTopNumber[];
  if (sim?.heroTiles && sim.heroTiles.length > 0) {
    numbers = sim.heroTiles.map((t) => ({ key: t.label, testID: 'pqv-sim-tile', value: t.value, label: t.caption ?? t.label, stack: t.caption != null, spoken: spokenNumber(t.label, t.value, t.note || null) }));
  } else {
    const weeks = showNextGame ? (scheduleQuery.data?.weeks ?? null) : null;
    const next = nextGameNumber(weeks, byeWeek);
    const projected = projectedNumber(weeks);
    const valueText = score != null ? Math.round(score).toLocaleString() : '—';
    numbers = [
      {
        key: 'value',
        value: valueText,
        label: valueLabelWithRank(valueWord, isSim ? null : scoped.overallRank),
        spoken: score != null ? `${valueWord} ${valueText}` : 'Value, none yet',
        why:
          score != null
            ? { metric: request.valueLabel ? 'trade_value' : 'value', chart: asOf == null && historyQuery.data && ratingHistoryCaption(historyQuery.data) ? <PlayerValueHistory history={historyQuery.data} /> : null, testID: 'pqv-value-why' }
            : loading
              ? undefined
              : {
                  metric: request.valueLabel ? 'trade_value' : 'value',
                  title: 'Why there is no value',
                  extra: [request.valueNote ?? resolved?.value_note ?? 'No market value yet', 'A player gets a value once the market prices him. Until then the tile stays empty rather than showing a made-up number.'],
                  testID: 'pqv-value-empty',
                },
      },
      { key: 'next', value: next.value, label: next.sub ?? next.label, spoken: spokenNumber(next.label, next.value, next.sub) },
      { key: 'projected', value: projected.value, label: projected.label, spoken: spokenNumber(projected.label, projected.value, null) },
    ];
  }
  const advice = quickAdvice(sim ? sim.advice : model?.decision_fit_narrative);
  const rookie = rookieBadge(bio);
  const leagueNote = onWaivers ? 'Free agent in your league' : null;
  const byeText = byeWeek != null ? byePillText(byeWeek, resolved?.on_bye_this_week ?? false, availability?.unavailable ?? false) : null;
  const tierText = scoped.tier ? `${sentenceCase(scoped.tier)} tier` : null;
  const overview = overviewFacts([
    resolved?.on_bye_this_week ? byeText : null, // a bye this week comes first; any other bye waits its turn
    tierText,
    roleAfterTier(scoped.tier, scoped.opportunityLabel),
    ...headerTags.map((tag) => (tag.key === 'owner' && !/^your\b/i.test(tag.label) ? `On ${tag.label}` : tag.label)),
    rookie ? rookie.label : null,
    byeText,
    leagueNote,
    ranks,
  ]);
  // Under Profile: the facts that have no badge of their own (the injury chip takes the age's place beside the team, so the age is here).
  const details = overviewFacts([tierText, chip && age != null ? `Age ${age}` : null, byeText, leagueNote, ranks], Infinity);
  const hasDetails = details.length > 0 || Boolean(scoped.opportunityLabel || headerTags.length > 0 || rookie || (injury && !chip));
  const overviewNotes = [
    ...(mismatch ? [mismatch] : []),
    ...(usageCaption ? [usageCaption] : []),
    ...(realWorld.showDepthChartNote && model?.depth_chart_note ? [model.depth_chart_note] : []),
    // The numbers row shows a figure and a caption only; a sim or prospect tile's extra line (range, market pick, class year) reads here.
    ...(sim?.heroTiles ?? []).filter((t) => t.note).map((t) => `${t.label}: ${t.note}`),
  ];
  const signalChips = (
    <>
      {scoped.opportunityLabel ? <ToneBadge label={scoped.opportunityLabel} color={tagToneColor(opportunityLabelTone(scoped.opportunityLabel), colors)} size="xs" /> : null}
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
          <ToneBadge label={`Health: ${injury}`} color={injuryTone(player.injury_status) === 'danger' ? colors.danger : colors.warning} size="xs" />
        )
      ) : null}
      {rookie ? <PlayerBadge kind="rookie" detail={rookie.detail} /> : null}
      {byeWeek != null && resolved?.on_bye_this_week && !(availability?.unavailable ?? false) ? (
        <SymbolKeyTap id="bye" label="On bye">
          <ToneBadge label="On bye this week" color={colors.textTertiary} />
        </SymbolKeyTap>
      ) : null}
    </>
  );
  const detailsSection = hasDetails ? (
    <Section title="Details" info={helpLines.some(Boolean) && helpCopy.showsHelp ? <InfoMark label={isSim ? 'Overall and Tier' : 'Value, Overall and Tier'} beginnerOnly lines={helpLines} /> : null}>
      <PlayerQuickDetails facts={details} chips={signalChips} />
    </Section>
  ) : null;
  // Sim: its own buttons (Add to trade, Put on the block). Desk: the main action, Compare and the "..." menu.
  const actionsRow = sim ? (
    sim.actions ? <View style={styles.actionRow} testID="pqv-actions">{sim.actions}</View> : null
  ) : target && remote ? (
    <View style={styles.actionRow} testID="pqv-actions">
      {mainAction ? <Button label={mainAction.label} size="sm" accessibilityLabel={mainAction.accessibilityLabel} onPress={mainAction.onPress} style={styles.actionMain} /> : null}
      <Button label="Compare" variant="secondary" size="sm" onPress={openCompare} style={styles.actionButton} />
      <Menu
        label="More actions"
        testID="player-more-actions"
        items={menuItems}
        trigger={
          <View style={styles.moreButton}>
            <Icon name="more" size="md" color={colors.textSecondary} />
          </View>
        }
      />
    </View>
  ) : null;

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
          <PlayerQuickOverviewHead facts={overview} notes={overviewNotes} />
          {sim?.overview ?? null}
          {isSim && realWorld.showDepthChart && sim?.depthChart !== undefined ? <DepthChartSection chart={sim.depthChart} idPrefix="simpqv" /> : null}
          {bodyGate ?? (
            <View style={styles.body}>
              {isSim ? null : <PlayerQuickUsageRow trend={model?.usage_trend ?? null} loading={loading} locked={model?.usage_profile?.gated === true} />}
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
              !remote ? <View style={styles.body}>{detailsSection}{sim?.profile ?? null}</View> : bodyGate ?? (
                <View style={styles.body}>
                  {detailsSection}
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
          <SheetScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            <PlayerQuickTop
              reserveRight={layout.touchMin * 2 + spacing.sm}
              playerId={player.player_id}
              avatarId={remote ? player.player_id : null}
              name={name}
              contextLabel={request.sourceLabel}
              position={position}
              team={team}
              ageText={sim?.headerMeta?.line ?? String(age ?? (loading ? '—' : 'N/A'))}
              tier={scoped.tier}
              loadingIdentity={loading}
              teamLogo={sim?.headerMeta?.logo ?? null}
              nameAccessory={chip ? <InjuryChip compact chip={chip} expanded={injuryOpen} onToggle={injuryPanel ? () => setInjuryOpen((open) => !open) : undefined} /> : null}
              belowIdentity={injuryPanel ? <InjuryPanel view={injuryPanel} open={injuryOpen} /> : null}
              ring={isSim ? (sim?.heroGrade ?? null) : undefined}
              overallRating={overallRating}
              ringColor={overallRating != null ? overallRatingColor(overallRating, colors) : colors.accent}
              ovrChart={
                hasSubRatings && !isSim ? (
                  <>
                    <ModelRadarChart ratings={subRatings} />
                    {subRatings.every((item) => item.rating != null) ? null : <SubRatingRow ratings={subRatings} size="md" />}
                  </>
                ) : null
              }
              numbers={numbers}
              advice={advice}
              adviceLoading={loading && !isSim}
            >
              {actionsRow}
            </PlayerQuickTop>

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

            {customSections || sim?.noMarket ? null : <ValuesCredit freshness={['values', 'injuries']} />}
          </SheetScrollView>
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
    // 22 = grip row (24) + content top (4) - 6: the 44pt targets centre on the name row (the header has no card around it).
    topActions: { position: 'absolute', top: 22, right: spacing.lg, zIndex: 2, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    // The two buttons float over scrolling content: each gets the header button's round opaque backing (a 32 disc in its 44 cell), so text never shows through them.
    actionCell: { width: layout.touchMin, height: layout.touchMin, alignItems: 'center', justifyContent: 'center' },
    actionBacking: { position: 'absolute', width: layout.roundButton, height: layout.roundButton, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.cardBorder },
    body: { gap: spacing.lg },
    section: { gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.md },
    statGroup: { gap: spacing.xs },
    groupTitle: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    adpLine: { fontSize: FS.label, color: colors.textSecondary },
    actionButton: { flex: 1 },
    actionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    actionMain: { flex: 1.3 },
    moreButton: { width: layout.touchMin, height: layout.touchMin, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  });
}
