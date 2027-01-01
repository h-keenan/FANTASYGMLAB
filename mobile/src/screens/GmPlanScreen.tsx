import { watchlistFullNotice } from '../lib/watchlistFull';
import { TERMS } from '../lib/terms';
import { useValuationLens } from '../context/ValuationLensContext';
import { SurfaceChipPill } from '../components/SurfaceChips';
import NeedsRoomsModule from '../components/NeedsRoomsModule';
import { planPhaseChips } from '../lib/computedSurface';
import { useUndoableRemoval } from '../components/UndoToast';
import ModuleMore from '../components/ModuleMore';
import Button from '../components/Button';
import type { TabIconName } from '../lib/tabIcons';
import FreeLimitNote from '../components/FreeLimitNote';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import AccentCard from '../components/AccentCard';
import CompactModule from '../components/CompactModule';
import { LinkModule } from '../components/ModuleTemplates';
import { listSummaryParts } from '../lib/moduleTemplates';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import { tradeIdeaGainText, tradeIdeaSummaryParts } from '../lib/tradeIdeaSummary';
import { bandCompactTone, deltaBand } from '../lib/verdictTone';
import ProgressiveRows from '../components/ProgressiveRows';
import AnimatedCard from '../components/AnimatedCard';
import AppText from '../components/AppText';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import GridBackground from '../components/GridBackground';
import IconRow from '../components/IconRow';
import InsightRow from '../components/InsightRow';
import ToneBadge from '../components/ToneBadge';
import OverallRatingBadge from '../components/OverallRatingBadge';
import PlayerIdentityRow from '../components/PlayerIdentityRow';
import InfoMark from '../components/InfoMark';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { PLAIN_COPY } from '../lib/experienceCopy';
import PremiumLock from '../components/PremiumLock';
import SectionHeading from '../components/SectionHeading';
import { ViewTabs } from '../components/PageControlRow';
import DashboardStatRow from '../components/DashboardStatRow';
import { Avatars, OutlookRow, TradeRow, tradeAvatarPeople } from '../components/GmPlanSteps';
import { CappedList, GmPlanHero, PlanList } from '../components/GmPlanGlass';
import { GM_PLAN_VIEW_COPY, coreCountLabel, gmPlanHeroView, rosterMoreLabel } from '../lib/gmPlanView';
import { SectionTitle } from '../components/TitleKit';
import { countPlanNeeds, planHeaderChips } from '../lib/gmPlanHeader';
import { targetContextLine } from '../lib/gmTargetsPresentation';
import WhyLine from '../components/WhyLine';
import { buildPlanSteps, buildPlanWhy, planFacts, planStatTiles, type PlanStance } from '../lib/gmPlanPlan';
import SkeletonBlock, { SkeletonCard, SkeletonRows } from '../components/Skeleton';
import SharedTradeIdeaCard from '../components/TradeIdeaCard';
import ExchangeSide from '../components/ExchangeSide';
import {
  api,
  TEAM_STANCE_OPTIONS,
  type TeamStance,
  type GmPlanFocusArea,
  type GmPlanResponse,
  type NeedsModel,
  type GmPlanTradeItem,
  type GmTarget,
  type TradeIdea,
  type LineupPlayer,
  type PlayoffOddsTeam,
  type RankedPlayer,
  type TeamRanking,
} from '../lib/api';
import { tradeHubRouteParams, tradeIdeaTargetPlayerId } from '../lib/tradeIdeaTarget';
import { toUserErrorMessage } from '../lib/errorMessages';
import { buildPlanSnapshot, deadlineWeek, type PlanSnapshotTile } from '../lib/gmPlanSnapshot';
import { normalizeGmPlanTab } from '../lib/homeRedirects';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import { useNotice } from '../components/NoticeToast';
import { createPendingRemovals } from '../lib/pendingRemovals';
import { useGmStance } from '../context/GmStanceContext';
import { useOrbClearance } from '../lib/orbLayout';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { useDensity } from '../context/DensityContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { LINK_HIT_SLOP, layout, radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { Collapse, PresenceList } from '../components/Presence';
import { useLatestGate } from '../lib/useLatestGate';
import Icon from '../components/Icon';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'GmPlan'>;
type IconName = React.ComponentProps<typeof Ionicons>['name'];
type Tab = 'overview' | 'trades' | 'core' | 'watching';

const TABS: Array<{ key: Tab; label: string; glyph: TabIconName }> = [
  { key: 'overview', label: 'Overview', glyph: 'overview' },
  { key: 'trades', label: 'Trades', glyph: 'trades' },
  { key: 'core', label: 'Core', glyph: 'core' },
  { key: 'watching', label: TERMS.watchlist, glyph: 'watching' },
];

const HEADER_ICON: Record<'posture' | 'window' | 'needs', IconName> = {
  posture: 'compass-outline',
  window: 'time-outline',
  needs: 'medkit-outline',
};

const TILE_ICON: Record<'power' | 'capital' | 'odds' | 'record', IconName> = {
  power: 'stats-chart-outline',
  capital: 'layers-outline',
  odds: 'trophy-outline',
  record: 'flag-outline',
};

/**
 * GM Plan — the owner's concept structure: Overview | Trades | Core |
 * Watching. Overview is Team Situation (the declared stance, through the
 * shared GmStanceContext, plus the real trade-deadline banner), the Plan
 * Snapshot tiles and the top trade ideas; Trades adds the rest of the
 * season-arc roadmap; Core is the protected (untouchable) players; Watching
 * is the Watchlist list. Everything traces to a real signal; a tile or
 * section with no data is omitted or says so honestly. Mirrors web-next's
 * GmPlanContent.
 */

/** How long a loaded GM Plan counts as fresh when the page regains focus. */
const GM_PLAN_FRESH_MS = 30_000;

/** Adding a player to the tracked list failed with the server's reason (carried so the alert can say the Watchlist is full). */
class ProtectAddError extends Error {
  constructor(
    readonly reason: string | undefined,
    readonly cap?: number | null,
  ) {
    super(reason || 'not_available');
  }
}

export default function GmPlanScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const copy = useExperienceCopy();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagueId, leagueName } = route.params;
  const { stance, setStance } = useGmStance(leagueId);
  // The league's own valuation lens (was hard-coded to Dynasty, so a redraft league got Dynasty numbers).
  const { lens, lensReady } = useValuationLens(leagueId);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plan, setPlan] = useState<GmPlanResponse | null>(null);
  const [tab, setTab] = useState<Tab>(normalizeGmPlanTab(route.params.initialTab));
  const [showRoster, setShowRoster] = useState(false);
  const [snapshot, setSnapshot] = useState<PlanSnapshotTile[]>([]);
  const [roster, setRoster] = useState<LineupPlayer[]>([]);
  const [targets, setTargets] = useState<GmTarget[]>([]);
  // The server's Watchlist cap for Free (GET .../gm-targets), for the note.
  const [targetsMeta, setTargetsMeta] = useState<{ freeLimit?: number; isPremium?: boolean }>({});
  const [ranked, setRanked] = useState<Map<string, RankedPlayer>>(new Map());
  const [targetsFailed, setTargetsFailed] = useState(false);
  const loadedAt = useRef(0);
  // One busy flag per row: a second protect toggle never frees the first row while its request is still in flight.
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(() => new Set());
  // Read synchronously, so a second tap in the same frame cannot start a second request for the same row.
  const inFlightIds = useRef(new Set<string>()).current;
  const markBusy = useCallback((id: string, on: boolean) => {
    if (on) inFlightIds.add(id);
    else inFlightIds.delete(id);
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }, [inFlightIds]);
  // Targets removed and still inside the Undo window (or being committed): a reload from the server must not bring them back.
  const removals = useRef(createPendingRemovals()).current;
  const notify = useNotice();
  // The league and lens the plan on screen was read for: another lens's plan is never shown under the new one.
  const planFor = useRef('');
  const [tradeWindow, setTradeWindow] = useState<GmPlanResponse['trade_window']>(undefined);
  const [needsModel, setNeedsModel] = useState<NeedsModel | null>(null);

  // Re-selecting GM Plan with a tab (header star -> Watching) while it is
  // already mounted should switch tabs too.
  const requestedTab = route.params.initialTab;
  useEffect(() => {
    if (requestedTab) setTab(normalizeGmPlanTab(requestedTab));
  }, [requestedTab]);

  useScreenHeaderTitle(navigation, 'GM Plan', leagueName);

  const gate = useLatestGate();
  const load = useCallback(
    async (isRefresh: boolean) => {
      const isCurrent = gate.begin();
      const key = `${leagueId}:${lens}`;
      const startedAt = removals.mark();
      setError(null);
      // Nothing on screen belongs to this league and lens yet: show loading, not the previous lens's plan.
      if (planFor.current !== key) setLoading(true);
      if (isRefresh) setRefreshing(true);
      try {
        // The plan and the roster are what the page is; the watch list and the rankings (values on rows) are best-effort,
        // so one failed side read never blanks the page or shows a false "nothing here".
        const [planResult, myTeam, targetsResult, rankings] = await Promise.all([
          api.getGmPlan(leagueId, { lens }),
          api.getLeagueMyTeam(leagueId, { lens }),
          api.getGmTargets(leagueId).catch(() => null),
          api.getLeagueRankings(leagueId, { lens }).catch(() => null),
        ]);
        // A slower answer for the previous league (or an earlier pull) must not land under this one.
        if (!isCurrent()) return;
        planFor.current = key;
        setPlan(planResult);
        setTradeWindow(planResult.trade_window ?? myTeam.trade_window);
        const seen = new Set<string>();
        setRoster(
          [...myTeam.starters, ...myTeam.bench].filter((p) => (seen.has(p.player_id) ? false : (seen.add(p.player_id), true))),
        );
        setTargetsFailed(targetsResult === null);
        if (targetsResult) {
          setTargets(targetsResult.targets.filter((t) => !removals.isHidden(t.player_id, startedAt)));
          setTargetsMeta({ freeLimit: targetsResult.free_limit, isPremium: targetsResult.is_premium });
        }
        if (rankings) setRanked(new Map(rankings.players.map((p) => [p.player_id, p])));
        loadedAt.current = Date.now();

        // Best-effort snapshot sources: a tile just doesn't render if a call fails.
        const [teamsResult, oddsResult, needsResult] = await Promise.all([
          api.getLeagueTeamRankings(leagueId, { lens }).catch(() => null),
          api.getLeaguePlayoffOdds(leagueId, { lens }).catch(() => null),
          api.getLeagueMyTeamNeeds(leagueId, { lens }).catch(() => null),
        ]);
        if (!isCurrent()) return;
        setNeedsModel(needsResult?.needs_model ?? null);
        const teams: TeamRanking[] = teamsResult?.teams ?? [];
        const rosterId = myTeam.roster_id;
        const odds: PlayoffOddsTeam | null = oddsResult?.teams?.find((t) => t.roster_id === rosterId) ?? null;
        setSnapshot(buildPlanSnapshot(teams.find((t) => t.roster_id === rosterId) ?? null, teams.length, odds));
      } catch (err) {
        if (isCurrent()) {
          // A failed re-read of the SAME league and lens keeps the plan (strip with Retry); another lens's plan never stays up.
          if (planFor.current !== key) setPlan(null);
          setError(toUserErrorMessage(err, 'Failed to load GM Plan.'));
        }
      } finally {
        if (isCurrent()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [gate, leagueId, lens, removals],
  );

  // Same freshness rule as Matchup: coming back from Compare, a sheet or Trades re-reads only what is older than the window
  // (none while there is no plan yet, or the last read failed); a lens or league change always reads (load changes identity).
  const loadedFor = useRef<typeof load | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!lensReady) return;
      const sameInputs = loadedFor.current === load;
      const fresh = plan !== null && !error && Date.now() - loadedAt.current < GM_PLAN_FRESH_MS;
      if (sameInputs && fresh) return;
      loadedFor.current = load;
      void load(false);
      // plan/error are read as of this focus, not triggers.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, lensReady]),
  );

  const protectedIds = useMemo(() => new Set(targets.filter((t) => t.untouchable).map((t) => t.player_id)), [targets]);
  const protectedRows = useMemo(() => roster.filter((p) => protectedIds.has(p.player_id)), [roster, protectedIds]);
  const otherRows = useMemo(() => roster.filter((p) => !protectedIds.has(p.player_id)), [roster, protectedIds]);
  const watching = useMemo(() => targets.filter((t) => !t.untouchable), [targets]);
  const targetsNote = (
    <FreeLimitNote
      kind="cap"
      noun={TERMS.watchlist}
      limit={targetsMeta.freeLimit}
      used={targets.length}
      isPremium={targetsMeta.isPremium}
    />
  );

  const onToggleProtect = useCallback(
    async (playerId: string, next: boolean) => {
      if (inFlightIds.has(playerId)) return;
      markBusy(playerId, true);
      const previousRow = targets.find((t) => t.player_id === playerId) ?? null;
      const tracked = previousRow !== null;
      setTargets((prev) =>
        tracked
          ? prev.map((t) => (t.player_id === playerId ? { ...t, untouchable: next } : t))
          : [...prev, { player_id: playerId, source_surface: 'team_stance', created_at: null, untouchable: next }],
      );
      // The add is saved on the server before the protect call runs: if only the second step fails, the row is a real watch target.
      let addedOnServer = false;
      try {
        if (next && !tracked) {
          const added = await api.addGmTarget(leagueId, playerId, 'team_stance');
          if (!added.ok) throw new ProtectAddError(added.reason, added.cap);
          addedOnServer = true;
        }
        if (next || tracked) {
          const result = await api.setGmTargetUntouchable(leagueId, playerId, next);
          if (!result.ok) throw new Error(result.reason || 'not_available');
        }
      } catch (err) {
        if (addedOnServer) {
          // Saved as a watch target, not protected: show what the server holds instead of hiding the saved half.
          setTargets((prev) => prev.map((t) => (t.player_id === playerId ? { ...t, untouchable: false } : t)));
          notify.alert('Could not protect this player', 'They were added to your watchlist, but not protected. Please try again.');
          return;
        }
        // Undo only this row: another row's change made meanwhile stays, and the person is told why it did not save.
        if (err instanceof ProtectAddError && err.reason === 'at_cap') {
          const full = watchlistFullNotice(err.cap, 'protecting');
          notify.alert(full.title, full.body);
        } else notify.alert('Could not update protected players', 'It was put back. Please try again.');
        setTargets((prev) => (previousRow ? prev.map((t) => (t.player_id === playerId ? previousRow : t)) : prev.filter((t) => t.player_id !== playerId)));
      } finally {
        markBusy(playerId, false);
      }
    },
    [leagueId, targets, markBusy, notify, inFlightIds],
  );

  // Removing a target is trivial to put back, so it is instant with an Undo
  // toast; the server call only runs once the undo window closes.
  const restoreTarget = useCallback(
    (row: GmTarget) => {
      removals.restore(row.player_id);
      setTargets((prev) => (prev.some((t) => t.player_id === row.player_id) ? prev : [row, ...prev]));
    },
    [removals],
  );
  const { schedule: scheduleRemoval, toast: undoToast } = useUndoableRemoval<GmTarget>({
    message: (row) => `Removed ${ranked.get(row.player_id)?.name ?? 'target'} from your targets.`,
    commit: async (row) => {
      try {
        await api.removeGmTarget(leagueId, row.player_id);
        removals.committed(row.player_id);
      } catch {
        restoreTarget(row);
        notify.alert('Could not remove from your targets', 'It was put back. Please try again.');
      }
    },
    restore: restoreTarget,
  });
  const onRemoveTarget = useCallback(
    (playerId: string) => {
      const row = targets.find((t) => t.player_id === playerId);
      if (!row) return;
      removals.remove(playerId);
      setTargets((prev) => prev.filter((t) => t.player_id !== playerId));
      scheduleRemoval(row);
    },
    [targets, scheduleRemoval, removals],
  );

  if (loading) {
    return (
      <View style={[styles.container, { paddingTop: headerHeight }]}>
        <GridBackground />
        <View style={styles.scrollContent}>
          <SkeletonBlock height={44} style={styles.skeleton} />
          <SkeletonCard rows={4} style={styles.skeleton} />
          <SkeletonCard rows={6} style={styles.skeleton} />
          <AnimatedCard style={styles.skeleton}>
            <SkeletonRows count={4} />
          </AnimatedCard>
        </View>
      </View>
    );
  }

  if (error && !plan) {
    return (
      <View style={[styles.container, { paddingTop: headerHeight }]}>
        <GridBackground />
        <ErrorState
          title="Couldn't load GM Plan"
          message={error}
          onRetry={() => {
            setLoading(true);
            void load(false);
          }}
        />
      </View>
    );
  }

  const gated = !plan || plan.quiet || plan.focus_areas.length === 0;
  const locked = plan?.is_premium === false;
  const weekAhead = deadlineWeek(tradeWindow);
  const pastDeadline = Boolean(tradeWindow?.trade_deadline_passed);
  const tradeArea = plan?.focus_areas.find((a) => a.key === 'trade_opportunities');
  const tradeItems = (tradeArea?.items ?? []).filter((i): i is GmPlanTradeItem => 'partner_team_name' in i);
  const otherAreas = (plan?.focus_areas ?? []).filter((a) => a.key !== 'trade_opportunities');
  const openTradeHub = (item?: GmPlanTradeItem) =>
    navigation.navigate('Trades', tradeHubRouteParams(leagueId, leagueName, item ? tradeIdeaTargetPlayerId(item) : undefined));

  const gateNotice = locked ? (
    <>
      <PremiumLock
        feature="gm_plan"
        leagueName={leagueName}
        title={plan?.upsell?.title || 'Your season-arc roadmap'}
        cta={plan?.upsell?.cta}
        description={plan?.upsell?.body || 'GM Plan is a Pro feature: where you stand, your best trade paths, and your roster construction.'}
      />
      <AnimatedCard style={styles.situation}>
        <AppText style={styles.stanceLabel}>{PLAIN_COPY.gmPlanProTitle}</AppText>
        <AppText style={styles.caption}>{PLAIN_COPY.gmPlanProBody}</AppText>
      </AnimatedCard>
    </>
  ) : gated ? (
    <AnimatedCard style={styles.hero}>
      <AppText style={styles.quietText}>
        {plan?.reason === 'no_sleeper_username_linked'
          ? 'Link your Sleeper account to see a GM Plan for this league.'
          : 'Not enough to build a GM Plan yet.'}
      </AppText>
    </AnimatedCard>
  ) : null;

  const facts = planFacts(snapshot);
  const statTiles = planStatTiles(snapshot);
  const stanceKey = (stance || '') as PlanStance;
  const planSteps = buildPlanSteps({
    stance: stanceKey,
    tradeCount: tradeItems.length,
    partners: tradeItems.map((t) => t.partner_team_name).filter(Boolean),
    topConfidence: tradeItems.find((t) => t.trade_confidence_label)?.trade_confidence_label ?? null,
    capital: facts.capital,
    areas: otherAreas.map((a) => ({ key: a.key, title: a.title, framing: a.framing ?? '', count: a.items.length, hasSignal: a.status !== 'no_signal' && a.items.length > 0 })),
  });
  const headerChips = planHeaderChips({
    stance: stanceKey,
    deadlineWeek: weekAhead,
    pastDeadline,
    needs: countPlanNeeds(plan?.focus_areas ?? []),
  });
  const planWhy = buildPlanWhy(stanceKey, facts, null); // the hero's deadline chip is the one place the deadline shows
  const heroView = gmPlanHeroView({
    stance: stanceKey,
    deadlineWeek: weekAhead,
    pastDeadline,
    tradeCount: tradeItems.length,
    oddsPct: facts.oddsPct,
    record: facts.record,
    needs: countPlanNeeds(plan?.focus_areas ?? []),
  });
  // The hero's deadline chip is the one place the trade deadline shows (the Team situation card, its banner, the Why strip and the Why bullets
  // leave it out while the hero is drawn); a Free plan has no hero, so its Team situation card keeps the deadline.
  const heroDrawn = !gateNotice;
  const stanceUnset = heroDrawn && stanceKey === '';
  // The three stance choices: inline in the hero while nothing is set, in the Team situation card after. One control, one set of handlers.
  const stancePicker = (
    <View style={styles.stanceRow} accessibilityRole="tablist">
      {TEAM_STANCE_OPTIONS.map((option) => {
        const active = stance === option.value;
        const look = stanceLook(option.value, colors);
        return (
          <PressableScale
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            key={option.value}
            style={[
              styles.stanceChip,
              active && { borderColor: look.color, backgroundColor: `${look.color}29`, borderBottomWidth: 3 },
            ]}
            onPress={() => {
              if (!active) setStance(option.value);
            }}
            accessibilityState={{ selected: active }}
          >
            <Ionicons name={look.icon} size={18} color={active ? look.color : colors.textSecondary} />
            <AppText style={[styles.stanceLabel, active && { color: look.color }]}>{option.label}</AppText>
            <AppText style={styles.stanceTagline}>{look.tagline}</AppText>
          </PressableScale>
        );
      })}
    </View>
  );
  const phaseChips = planPhaseChips({ phaseLabel: plan?.season_phase_label, stanceLabel: plan?.team_stance_label, stanceTileShown: stanceKey !== '' });

  const tradeIdeasParts = () =>
    gateNotice
      ? [{ key: 'gate', text: 'Locked until GM Plan is available for this league', tone: 'muted' as const }]
      : tradeItems.length === 0
        ? listSummaryParts({ count: 0, noun: 'trade idea', none: 'No trade ideas right now', highlights: [tradeArea?.watch_for] })
        : // The count rides the row's value chip; the line names the partners.
          [{ key: 'partners', text: tradeItems.slice(0, 2).map((item) => `${item.partner_team_name || 'Trade idea'}${item.trade_gain != null ? ` ${item.trade_gain > 0 ? '+' : ''}${Math.round(item.trade_gain).toLocaleString()}` : ''}`).join(' · ') }];

  const tradeCards = (limit?: number) =>
    gateNotice ??
    (tradeItems.length === 0 ? (
      <EmptyState
        icon="swap-horizontal-outline"
        title="No trade ideas right now"
        subtitle={tradeArea?.watch_for || 'Check back as rosters change.'}
        actionLabel="Open Trade Hub"
        onPressAction={() => openTradeHub()}
      />
    ) : (
      <CappedList
        testID="gm-plan-trade-list"
        noun="trade idea"
        items={(limit ? tradeItems.slice(0, limit) : tradeItems).map((item, index) => (
          item.send_assets?.length || item.receive_assets?.length ? (
            // Same idea card as the Trade Hub screen (GM Plan only carries a
            // subset of the idea fields, so the card hides what is absent).
            <SharedTradeIdeaCard
              key={`trade-${index}`}
              idea={gmPlanItemToIdea(item)}
              leagueId={leagueId}
              leagueName={leagueName}
              navigation={navigation}
            />
          ) : (
            <TradeIdeaCard key={`trade-${index}`} item={item} onViewDetails={() => openTradeHub(item)} />
          )
        ))}
      />
    ));

  const protectRow = (player: LineupPlayer, isLast: boolean) => (
    <View key={player.player_id} style={[styles.row, !isLast && styles.rowDivider]}>
      <View style={styles.identity}>
        <PlayerIdentityRow
          playerId={player.player_id}
          name={player.name}
          position={player.position}
          team={player.team}
          tier={player.tier}
          contextLine={protectedIds.has(player.player_id) ? 'Held out of trade ideas' : 'Open to trade offers'}
          showDivider={false}
        />
      </View>
      <OverallRatingBadge rating={ranked.get(player.player_id)?.overall_rating ?? null} />
      <PressableScale accessibilityRole="button"
        style={[styles.tag, protectedIds.has(player.player_id) && styles.tagActive]}
        onPress={() => onToggleProtect(player.player_id, !protectedIds.has(player.player_id))}
        disabled={busyIds.has(player.player_id)}
        accessibilityLabel={protectedIds.has(player.player_id) ? 'Remove protected flag' : 'Mark protected'}
      >
        {busyIds.has(player.player_id) ? (
          <ActivityIndicator size="small" color={colors.textSecondary} />
        ) : (
          <AppText style={[styles.tagText, protectedIds.has(player.player_id) && styles.tagTextActive]}>
            {protectedIds.has(player.player_id) ? 'Protected' : 'Protect'}
          </AppText>
        )}
      </PressableScale>
    </View>
  );

  const rosterLine = (
    <PressableScale accessibilityRole="button"
      style={styles.moreRow}
      onPress={() => {
        setTab('core');
        setShowRoster(true);
      }}
    >
      <AppText style={styles.moreText}>{rosterMoreLabel(otherRows.length)}</AppText>
      <Icon name="chevron-right" size="sm" color={colors.textSecondary} />
    </PressableScale>
  );

  return (
    <View style={[styles.container, { paddingTop: headerHeight }]}>
      <GridBackground />

      <ScrollView {...FOOTER_SCROLL}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: orbClearance }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        {error ? <RefreshFailedStrip onRetry={() => void load(true)} /> : null}
        <View style={styles.tabs}>
          <ViewTabs<string>
            label="GM Plan section"
            options={TABS.map((t) => t.label)}
            value={TABS.find((t) => t.key === tab)?.label ?? 'Overview'}
            onChange={(label) => setTab(TABS.find((t) => t.label === label)?.key ?? 'overview')}
            testID="gm-plan-view-tabs"
          />
        </View>

        {tab === 'overview' ? (
          <View style={styles.overviewStack}>
            {!gateNotice ? (
              <GmPlanHero
                view={heroView}
                choices={stanceUnset ? stancePicker : undefined}
                onPrimary={
                  heroView.primary?.target === 'trades'
                    ? () => setTab('trades')
                    : heroView.primary?.target === 'waivers'
                      ? () => navigation.navigate('Waivers', { leagueId, leagueName })
                      : undefined
                }
                why={
                  <>
                    {phaseChips.length > 0 ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs }} testID="gm-plan-phase-chips">
                        {phaseChips.map((chip) => (
                          <SurfaceChipPill key={chip.key} chip={chip} testID="gm-plan-phase-chip" />
                        ))}
                      </View>
                    ) : null}
                    {stanceUnset ? <AppText style={styles.caption}>Tell us how you see this team right now. We lean trade-idea language toward that stance, and use it to shape your trade and lineup value adjustments too.</AppText> : null}
                    <DashboardStatRow
                      topic="plan"
                      dense
                      items={headerChips.filter((c) => c.key !== 'window' && !(c.key === 'posture' && stanceUnset)).map((c) => ({ label: c.label, icon: HEADER_ICON[c.key], value: c.value, note: c.note }))}
                    />
                    {statTiles.length > 0 ? (
                      <DashboardStatRow
                        topic="plan"
                        dense
                        items={statTiles.map((t) => ({ label: t.label, icon: TILE_ICON[t.key], value: t.value, note: t.note }))}
                      />
                    ) : null}
                    {planWhy ? (
                      <View style={{ gap: spacing.xs }}>
                        <AppText style={styles.whyHeadline}>{planWhy.headline}</AppText>
                        {planWhy.bullets.map((line) => (
                          <AppText key={line} style={styles.caption}>
                            {'\u2022 '}
                            {line}
                          </AppText>
                        ))}
                        <ModuleMore label="Full analysis" onPress={() => navigation.navigate('MyTeam', { leagueId, leagueName })} />
                      </View>
                    ) : null}
                  </>
                }
              />
            ) : null}

            {stanceUnset ? null : (
            <CompactModule
              id="gmplan.situation"
              title="Team situation"
              icon="plan"
              value={TEAM_STANCE_OPTIONS.find((o) => o.value === stance)?.label ?? 'Not set'}
              valueTone={TEAM_STANCE_OPTIONS.find((o) => o.value === stance) ? 'action' : 'warning'}
              info={
                <InfoMark
                  label="your team stance"
                  beginnerOnly
                  lines={[stance ? copy.help(stanceLook(stance as TeamStance, colors).help) : null]}
                />
              }
              tone="action"
              defaultOpen={!TEAM_STANCE_OPTIONS.find((o) => o.value === stance)}
              parts={[
                heroDrawn ? { key: 'how', text: 'How you see this team' } : weekAhead !== null ? { key: 'deadline', text: `Trade deadline Wk ${weekAhead}` } : pastDeadline ? { key: 'deadline', text: 'Past the trade deadline', tone: 'muted' } : { key: 'how', text: 'How you see this team' },
              ]}
            >
            <View style={styles.situation}>
              {stancePicker}
              {TEAM_STANCE_OPTIONS.find((o) => o.value === stance) ? (
                <WhyLine
                  line={`${TEAM_STANCE_OPTIONS.find((o) => o.value === stance)!.label}: ${stanceLook(stance as TeamStance, colors).tagline}`}
                  label={`${TEAM_STANCE_OPTIONS.find((o) => o.value === stance)!.label} stance`}
                  testID="stance-why"
                >
                  {TEAM_STANCE_OPTIONS.find((o) => o.value === stance)!.description}
                </WhyLine>
              ) : (
                <AppText style={styles.caption}>Pick the stance that fits your team right now.</AppText>
              )}
              {heroDrawn ? null : weekAhead !== null ? (
                <PressableScale accessibilityRole="button" style={styles.banner} onPress={() => openTradeHub()}>
                  <ToneBadge label={`Week ${weekAhead}`} color={colors.accent} />
                  <View style={styles.bannerText}>
                    <AppText style={styles.bannerTitle}>Trade deadline: Week {weekAhead}</AppText>
                    <AppText style={styles.caption}>{stance ? 'Your stance shapes the trade ideas below.' : 'Declaring a stance sharpens your recommendations.'}</AppText>
                  </View>
                  <Icon name="chevron-right" size="sm" color={colors.accent} />
                </PressableScale>
              ) : pastDeadline ? (
                <IconRow icon="clock" color={colors.textTertiary} textStyle={styles.caption}>
                  Past the trade deadline
                </IconRow>
              ) : null}
            </View>
            </CompactModule>
            )}

            {gateNotice ? (
              <CompactModule id="gmplan.overview.trades" title="Trade ideas" icon="trades" value={tradeItems.length > 0 ? String(tradeItems.length) : undefined} parts={tradeIdeasParts()} defaultOpen>
                {gateNotice}
              </CompactModule>
            ) : (
              <PlanList
                steps={planSteps}
                previewFor={(step) =>
                  step.kind === 'trades' && tradeItems.length > 0 ? (
                    <View style={{ paddingTop: spacing.xs }}>
                      <Avatars people={tradeItems.slice(0, 3).flatMap((t) => tradeAvatarPeople(t).slice(1))} />
                    </View>
                  ) : null
                }
                bodyFor={(step) => {
                  if (step.kind === 'trades') {
                    return tradeItems.length === 0 ? (
                      tradeCards()
                    ) : (
                      <View>
                        <ProgressiveRows
                          items={tradeItems}
                          initial={4}
                          step={4}
                          rowHeight={150}
                          renderItem={(item, idx) => <TradeRow key={`${item.my_player_id}-${item.their_player_id}-${idx}`} item={item} onViewDetails={() => openTradeHub(item)} />}
                        />
                      </View>
                    );
                  }
                  if (step.kind === 'area' && step.areaKey) {
                    const area = otherAreas.find((x) => x.key === step.areaKey);
                    return area ? <FocusAreaBody focusArea={area} /> : null;
                  }
                  return null;
                }}
              />
            )}

            {!gateNotice ? <NeedsRoomsModule model={needsModel} /> : null}

            {roster.length > 0 ? (
              <View style={styles.coreSection} testID="gm-plan-core">
                <SectionTitle icon="core" topic="plan" right={<AppText style={styles.coreCount}>{coreCountLabel(protectedRows.length, roster.length)}</AppText>}>
                  {GM_PLAN_VIEW_COPY.protectedCore}
                </SectionTitle>
                {protectedRows.length > 0 ? (
                  <AnimatedCard style={styles.listCard}>
                    {protectedRows.slice(0, 3).map((p, i, arr) => protectRow(p, i === arr.length - 1))}
                  </AnimatedCard>
                ) : targetsFailed ? (
                  <RefreshFailedStrip text="Couldn't load your protected players." onRetry={() => void load(false)} />
                ) : (
                  <AnimatedCard style={styles.listCard}>
                    <AppText style={styles.caption}>No protected players yet</AppText>
                  </AnimatedCard>
                )}
                {otherRows.length > 0 ? rosterLine : null}
                <ModuleMore label="View protected core" onPress={() => setTab('core')} />
              </View>
            ) : null}

            <LinkModule
              title="Season Forecast"
              onPress={() => navigation.navigate('FantasySim', { leagueId, leagueName })}
              parts={[
                { key: 'a', text: 'Playoff odds, record, title odds', strong: true },
                { key: 'b', text: 'what swings them' },
                { key: 'c', text: 'Pro', tone: 'action' },
              ]}
            />
          </View>
        ) : null}

        {tab === 'trades' ? (
          <>
            <CompactModule id="gmplan.trades.ideas" title="Trade ideas" icon="trades" value={tradeItems.length > 0 ? String(tradeItems.length) : undefined} parts={tradeIdeasParts()} defaultOpen>
              {tradeCards()}
              <ModuleMore label="View all trade ideas" onPress={() => openTradeHub()} />
            </CompactModule>
            {!gateNotice ? otherAreas.map((area) => <FocusAreaSection key={area.key} focusArea={area} />) : null}
          </>
        ) : null}

        {tab === 'core' ? (
          <>
            <SectionHeading
              title="Protected Core"
              icon="lock-closed-outline"
              caption="Players you won't trade. Same flag as Watching's untouchable."
            />
            {targetsNote}
            {roster.length === 0 ? (
              <EmptyState icon="people-outline" title="No roster players found for this league" />
            ) : (
              <>
                {protectedRows.length > 0 ? (
                  <AnimatedCard style={styles.listCard}>
                    <ProgressiveRows items={protectedRows} rowHeight={72} renderItem={(p, i) => protectRow(p, i === protectedRows.length - 1)} />
                  </AnimatedCard>
                ) : targetsFailed ? (
                  <ErrorState title="Couldn't load your protected players" message="Check your connection and try again." onRetry={() => void load(false)} />
                ) : (
                  <EmptyState
                    icon="lock-open-outline"
                    title="No protected players yet"
                    subtitle="Protect the players you won't trade."
                    actionLabel={showRoster ? undefined : 'Show roster'}
                    onPressAction={() => setShowRoster(true)}
                  />
                )}
                {otherRows.length > 0 ? (
                  showRoster ? (
                    <>
                      <SectionHeading title="Rest of Roster" icon="people-outline" topGap={spacing.md} />
                      <AnimatedCard style={styles.listCard}>
                        <ProgressiveRows items={otherRows} rowHeight={72} renderItem={(p, i) => protectRow(p, i === otherRows.length - 1)} />
                      </AnimatedCard>
                    </>
                  ) : (
                    rosterLine
                  )
                ) : null}
              </>
            )}
          </>
        ) : null}

        {tab === 'watching' ? (
          <>
            <SectionHeading title={TERMS.watchlist} icon="eye-outline" caption="Considering or monitoring; not trade-protected." />
            {targetsNote}
            {targetsFailed && watching.length === 0 ? (
              <ErrorState title="Couldn't load your watch list" message="Check your connection and try again." onRetry={() => void load(false)} />
            ) : watching.length === 0 ? (
              <EmptyState
                icon="eye-outline"
                title="Nothing here yet"
                subtitle="Add players you're considering from a player's profile."
                actionLabel="Browse players"
                onPressAction={() => navigation.navigate('Players', { leagueId, leagueName })}
              />
            ) : (
              <View style={styles.stack}>
                {/* A removed target collapses out in place (and an Undo grows it back) instead of popping. */}
                <PresenceList
                  items={watching}
                  getKey={(t) => t.player_id}
                  render={(target) => {
                  const player = ranked.get(target.player_id) ?? null;
                  return (
                    <AnimatedCard style={styles.watchCard}>
                      <PlayerIdentityRow
                        playerId={target.player_id}
                        name={player?.name ?? `Player ${target.player_id}`}
                        position={player?.position}
                        team={player?.team}
                        tier={player?.tier}
                        contextLine={targetContextLine({ target, player })}
                        showDivider={false}
                        onPress={player ? () => openQuickView(player, { leagueId, leagueName }) : undefined}
                      />
                      <View style={styles.watchMeta}>
                        {player?.score != null ? (
                          <View>
                            <AppText style={styles.valueLabel}>Value</AppText>
                            <AppText style={styles.valueText}>{Math.round(player.score).toLocaleString()}</AppText>
                          </View>
                        ) : null}
                        <OverallRatingBadge rating={player?.overall_rating} positionRank={player?.position_rank} />
                      </View>
                      <MoreActions
                        primary={
                          <Button
                            variant="secondary"
                            size="sm"
                            label="Compare"
                            disabled={!player}
                            onPress={() => player && navigation.navigate('PlayerCompare', { player, leagueId, leagueName })}
                          />
                        }
                        label={`More actions for ${player?.name ?? target.player_id}`}
                      >
                        <Button variant="secondary" size="sm" label="Mark untouchable" disabled={busyIds.has(target.player_id)} onPress={() => onToggleProtect(target.player_id, true)} />
                        <Button variant="secondary" size="sm" label="Remove" onPress={() => onRemoveTarget(target.player_id)} />
                      </MoreActions>
                    </AnimatedCard>
                  );
                  }}
                />
              </View>
            )}
          </>
        ) : null}
      </ScrollView>
      {undoToast}
    </View>
  );
}

/** GM Plan trade items are a trimmed Trade Hub idea; map them onto the full
 * TradeIdea shape the shared card renders (absent fields stay empty and the
 * card hides them). */
function gmPlanItemToIdea(item: GmPlanTradeItem): TradeIdea {
  const gain = item.trade_gain ?? 0;
  return {
    partner_team_name: item.partner_team_name || 'Trade idea',
    partner_team_avatar_url: null,
    partner_team_archetype_label: '',
    partner_trade_tendency: 'Neutral',
    rationale: item.rationale,
    trade_gain: gain,
    confidence_label: item.trade_confidence_label,
    market_realism_label: '',
    reasoning_tags: [],
    package: { send: item.send_assets ?? [], receive: item.receive_assets ?? [] } as TradeIdea['package'],
    category: '',
    value_edge_band: '',
    impact_tag: '',
    landed_gm_target_player_ids: [],
  };
}

/** One primary action up front; the rest open on tap (compact, tap-to-expand). */
function MoreActions({ primary, label, children }: { primary: React.ReactNode; label: string; children: React.ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  return (
    <View>
      <View style={styles.moreActionsRow}>
        {primary}
        <PressableScale accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={label} onPress={() => setOpen((v) => !v)} style={styles.moreToggle}>
          <AppText style={styles.moreToggleText}>More <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.accent} /></AppText>
        </PressableScale>
      </View>
      <Collapse open={open}>
        <View style={styles.actions}>{children}</View>
      </Collapse>
    </View>
  );
}

function TradeIdeaCard({ item, onViewDetails }: { item: GmPlanTradeItem; onViewDetails: () => void }) {
  const { colors } = useThemeMode();
  const { showExplanations } = useDensity();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const injury = item.their_player_injury_display || '';
  const gain = item.trade_gain;
  const send = item.send_assets ?? [];
  const receive = item.receive_assets ?? [];
  const summary = tradeIdeaSummaryParts({
    gain: gain ?? 0,
    sendNames: send.length > 0 ? send.map((asset) => abbreviatePlayerName(asset.name)) : [abbreviatePlayerName(item.my_player)],
    receiveNames: receive.length > 0 ? receive.map((asset) => abbreviatePlayerName(asset.name)) : [abbreviatePlayerName(item.their_player)],
    confidenceLabel: item.trade_confidence_label,
  }).filter((part) => part.key !== 'gain');
  return (
    <CompactModule
      id={`gmplan.trade.${item.my_player_id}.${item.their_player_id}`}
      title={item.partner_team_name || 'Trade idea'}
      icon="trades"
      tone="accent"
      value={gain != null ? tradeIdeaGainText(gain) : undefined}
      valueTone={gain != null ? bandCompactTone(deltaBand(gain)) : undefined}
      parts={summary}
      accent={colors.accent}
      persist={false}
    >
      {send.length > 0 || receive.length > 0 ? (
        <View style={styles.stack}>
          <ExchangeSide side="send" assets={send} />
          <ExchangeSide side="get" assets={receive} />
        </View>
      ) : (
        <AppText style={styles.caption}>
          {item.my_player} → {injury ? `${item.their_player} (${injury})` : item.their_player}
        </AppText>
      )}
      <View style={styles.tradeFooter}>
        <AppText style={[styles.caption, styles.flex]}>
          {showExplanations ? item.rationale || item.trade_confidence_label : item.trade_confidence_label}
        </AppText>
        <Button variant="secondary" size="sm" label="View details" onPress={onViewDetails} />
      </View>
    </CompactModule>
  );
}

function FocusAreaSection({ focusArea }: { focusArea: GmPlanFocusArea }) {
  const names = focusArea.items.filter((i): i is GmPlanTradeItem => 'partner_team_name' in i).map((i) => i.partner_team_name).filter(Boolean);
  const parts =
    focusArea.status === 'no_signal'
      ? [{ key: 'none', text: focusArea.watch_for || 'Nothing to flag right now.', tone: 'muted' as const }]
      : listSummaryParts({ count: focusArea.items.length, noun: 'signal', highlights: names.length > 0 ? [names.join(', ')] : [focusArea.framing] });

  return (
    <CompactModule id={`gmplan.area.${focusArea.key}`} title={focusArea.title} parts={parts} defaultOpen={focusArea.status !== 'no_signal'}>
      <FocusAreaBody focusArea={focusArea} />
    </CompactModule>
  );
}

/** A focus area's framing line and items, without the module around it (the Overview steps nest it). */
function FocusAreaBody({ focusArea }: { focusArea: GmPlanFocusArea }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <>
      {focusArea.framing ? <AppText style={styles.caption}>{focusArea.framing}</AppText> : null}

      {focusArea.status === 'no_signal' ? (
        <View style={styles.listBare}>
          <InsightRow
            icon="information-circle-outline"
            color={colors.textSecondary}
            headline="Nothing to flag right now"
            detail={focusArea.watch_for}
            last
          />
        </View>
      ) : (
        <View style={styles.listBare}>
          {focusArea.items.map((item, index) => {
            const last = index === focusArea.items.length - 1;
            if ('outlook_topic' in item) return <OutlookRow key={`${focusArea.key}-${index}`} item={item} />;
            if ('injury_need_positions' in item) {
              const positions = item.injury_need_positions.join(', ');
              return (
                <InsightRow
                  key={`${focusArea.key}-${index}`}
                  icon="alert-circle-outline"
                  color={colors.danger}
                  headline={`${item.health_flag || item.label}: ${positions}`}
                  detail={item.summary || `No healthy bench cover at ${positions}.`}
                  last={last}
                />
              );
            }
            if ('rank' in item) {
              const tieNote = item.tied ? ' (tied)' : '';
              const weakSpot = 'relative_weak_spot' in item && item.relative_weak_spot;
              return (
                <InsightRow
                  key={`${focusArea.key}-${index}`}
                  icon={weakSpot ? 'alert-circle-outline' : 'checkmark-circle-outline'}
                  color={weakSpot ? colors.danger : colors.accent}
                  headline={`${item.label}: ${item.rank}${item.total_teams ? ` of ${item.total_teams}` : ''}${tieNote}`}
                  detail={weakSpot ? 'Relative weak spot in this league.' : undefined}
                  last={last}
                />
              );
            }
            if ('wins' in item) {
              return (
                <InsightRow
                  key={`${focusArea.key}-${index}`}
                  icon="ribbon-outline"
                  color={colors.accent}
                  headline={item.wins == null || item.losses == null ? 'Record not available' : `Record: ${item.wins}-${item.losses}${item.ties ? `-${item.ties}` : ''}`}
                  last={last}
                />
              );
            }
            if ('playoff_probability' in item) {
              const statusNote = item.clinched ? ' · Clinched' : item.eliminated ? ' · Eliminated' : '';
              const seedNote = item.median_seed ? `, projected ${item.median_seed}-seed` : '';
              return (
                <InsightRow
                  key={`${focusArea.key}-${index}`}
                  icon="trophy-outline"
                  color={colors.accent}
                  headline={`${Math.round(item.playoff_probability)}% to make the playoffs${seedNote}${statusNote}`}
                  last={last}
                />
              );
            }
            return null;
          })}
        </View>
      )}
    </>
  );
}

function stanceLook(
  stance: TeamStance,
  colors: ThemeColors,
): { color: string; icon: keyof typeof Ionicons.glyphMap; tagline: string; help: 'stanceRebuilding' | 'stanceCompeting' | 'stanceBalanced' } {
  if (stance === 'rebuilding') return { color: colors.accent, icon: 'leaf-outline', tagline: 'Youth + picks', help: 'stanceRebuilding' };
  if (stance === 'competing') return { color: colors.success, icon: 'trophy-outline', tagline: 'Win now', help: 'stanceCompeting' };
  return { color: colors.accent, icon: 'scale-outline', tagline: 'Both ways', help: 'stanceBalanced' };
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: 'transparent' },
    scrollContent: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl },
    skeleton: { marginBottom: spacing.md },
    tabs: { marginBottom: spacing.md },
    stack: { gap: spacing.sm },
    overviewStack: { gap: layout.sectionGap },
    coreSection: { gap: spacing.sm },
    coreCount: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    whyHeadline: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textPrimary },
    flex: { flex: 1 },
    hero: { gap: spacing.xs },
    quietText: { fontSize: FS.body, color: colors.textSecondary, lineHeight: 22 },
    phaseLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.accent },
    headline: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, lineHeight: 23 },
    caption: { fontSize: FS.label, color: colors.textSecondary },
    link: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    outlookRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
    outlookText: { flex: 1, minWidth: 0, gap: 2 },
    outlookTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    outlookBody: { fontSize: FS.label, color: colors.textSecondary },
    situation: { gap: spacing.sm },
    stanceRow: { flexDirection: 'row', gap: spacing.sm },
    stanceChip: {
      flex: 1,
      minWidth: 0,
      alignItems: 'center',
      gap: 2,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.xs,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
      backgroundColor: colors.glass,
    },
    stanceLabel: { fontSize: FS.label, fontWeight: '800', color: colors.textSecondary },
    stanceTagline: { fontSize: FS.caption, color: colors.textTertiary },
    banner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.sm,
      borderRadius: radii.md,
      backgroundColor: colors.accentMuted,
    },
    bannerText: { flex: 1, gap: 2 },
    bannerTitle: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    cell: {
      width: '48.5%',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    cellBody: { flex: 1, gap: 4 },
    cellLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    cellLabel: { flexShrink: 1, fontSize: FS.label, color: colors.textTertiary },
    cellValue: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    cellNote: { fontSize: FS.label, color: colors.textTertiary },
    bar: { height: 5, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
    barFill: { height: 5, backgroundColor: colors.accent },
    tradeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
    tradeTitle: { flex: 1, fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    gain: { fontSize: FS.bodyLg, fontWeight: '800' },
    tradeFooter: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
    section: { marginBottom: spacing.lg },
    listCard: { paddingVertical: spacing.xs, marginBottom: spacing.sm },
    // A plain list inside a module (the module is the card).
    listBare: { marginBottom: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    identity: { flex: 1 },
    tag: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radii.sm,
      borderWidth: 1,
      borderColor: colors.border,
      minWidth: 78,
      alignItems: 'center',
    },
    tagActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    tagText: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    tagTextActive: { color: colors.background },
    moreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: spacing.md,
      borderRadius: radii.md,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
      backgroundColor: colors.glass,
      marginBottom: spacing.lg,
    },
    moreText: { fontSize: FS.bodySm, color: colors.textSecondary },
    watchCard: { gap: spacing.sm },
    watchMeta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    valueLabel: { fontSize: FS.caption, color: colors.textTertiary },
    valueText: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    moreActionsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    moreToggle: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
    moreToggleText: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
    actions: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  });
}
