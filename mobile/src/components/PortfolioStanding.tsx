import InfoMark from './InfoMark';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import PositionBadge from './PositionBadge';
import { rosterValueRankLabel } from '../lib/computedSurface';
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import AppText from './AppText';
import ErrorState from './ErrorState';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import FadeInView from './FadeInView';
import EmptyState from './EmptyState';
import PercentileBar from './PercentileBar';
import PremiumLock from './PremiumLock';
import PortfolioFreeStanding from './PortfolioFreeStanding';
import BriefingItemPlayers from './BriefingItemPlayers';
import TeamAvatar from './TeamAvatar';
import ToneBadge from './ToneBadge';
import SectionHeading from './SectionHeading';
import PortfolioExposurePanel from './PortfolioExposurePanel';
import PortfolioSharePreviewModal from './PortfolioSharePreviewModal';
import SegmentedTabBar from './SegmentedTabBar';
import SkeletonBlock, { SkeletonPage } from './Skeleton';
import {
  api,
  type DashboardItem,
  type PortfolioFailedLeague,
  type PortfolioLeague,
  type PortfolioLeagueResponse,
  type PortfolioSavedLeague,
} from '../lib/api';
import { portfolioMetadata, showSignalReason, type SignalPlayer } from '../lib/portfolioSignals';
import { composePortfolio, type PortfolioLeagueState } from '../lib/portfolioProgress';
import {
  PORTFOLIO_FRESH_MS,
  PORTFOLIO_ROW_MIN_HEIGHT,
  PORTFOLIO_SHELL_SKELETON_COUNT,
  PORTFOLIO_SPLASH_DELAY_MS,
  startLeagueLoader,
  type LeagueLoader,
} from '../lib/portfolioLoader';
import { useDelayedFlag } from '../lib/useDelayedFlag';

const SLOW_LEAGUE_MS = 10_000;
import { categoryMeta } from '../lib/dashboardItemPresentation';
import { setLastLeague } from '../lib/lastLeague';
import { ESPN_NOT_SUPPORTED } from '../lib/leaguesGlance';
import { winShare } from '../lib/percentile';
import { queryKeys } from '../lib/queryKeys';
import { toUserErrorMessage } from '../lib/errorMessages';
import { SAVED_LEAGUES_UNAVAILABLE_COPY, SavedLeaguesUnreadableError, importedLeaguesNote, requireReadableSavedLeagues } from '../lib/portfolioUnreadable';
import { invalidateSavedLeagues } from '../lib/useSavedLeagues';
import ConfirmInPlace from './ConfirmInPlace';
import RefreshFailedStrip from './RefreshFailedStrip';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import TextWithArrow from './TextWithArrow';

type Navigation = NativeStackNavigationProp<RootStackParamList>;

function recordLabel(league: PortfolioLeague): string {
  if (league.wins == null || league.losses == null) return '';
  const base = `${league.wins}-${league.losses}`;
  return league.ties ? `${base}-${league.ties}` : base;
}

/**
 * coridian_-approved cross-league "Portfolio" view: standing/needs/
 * opportunities across every saved league at once, reusing GET /v1/portfolio
 * (services/mobile_api_service.py), which itself reuses the exact same
 * per-league engine the single-league Dashboard already uses
 * (modules.dashboard_engine.build_league_summary) — this screen adds no new
 * aggregation of its own, just a compact row per league.
 *
 * One continuous grouped surface with internal dividers (Magna Carta §12),
 * not a separately-bordered card per league: each row is a league identity +
 * record/rank header, plus that league's single highest-priority item from Today
 * tile rendered with the shared InsightRow (§28) — the same "top need or
 * opportunity" headline the Dashboard itself leads with, not a new summary.
 * Tapping a row jumps straight into that league's own Dashboard, the same
 * "switch and go manage it" behavior LeagueSwitcherHeaderButton already uses.
 *
 * coridian_, 2026-10-21: "portfolio still takes too long on mobile" — real
 * cause, confirmed by measuring the actual engines this screen's endpoint
 * runs (see the PR for timings): GET /v1/portfolio's own per-league compute
 * is NOT the dominant cost once a request lands (every prior perf pass
 * already fixed the hang-proofing/duplicate-work/cross-worker-caching parts
 * of that). This screen was the one data-fetching screen in the whole app
 * still on the RETIRED hand-rolled `useFocusEffect` fetch pattern (every
 * other screen — Dashboard, MyTeam, Matchup, PlayerDetail, LeagueDetail,
 * Alerts, Recap, Teams — already moved to the shared React Query client,
 * see lib/queryClient.ts) instead of `useQuery`. That meant Portfolio paid
 * a full, uncached GET /v1/portfolio — recomputing every saved league's
 * summary from scratch server-side if its 30s Redis window had lapsed —
 * on EVERY single focus (tab switch, or just backing out of a league's own
 * Dashboard), with no "paint last-known-good instantly, refresh quietly
 * behind it" behavior and no visible refresh indicator: the old data sat
 * frozen on screen for the whole request instead of showing anything was
 * happening. `useQuery` below gives it the exact same cache-first/
 * background-refetch treatment the rest of the app already relies on.
 */
export interface PortfolioStandingHandle {
  /** Starts loading the leagues below the fold (the host list reached its end). */
  unlock: () => void;
}

const PortfolioStanding = forwardRef<PortfolioStandingHandle>(function PortfolioStanding(_props, ref) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const navigation = useNavigation<Navigation>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [shareOpen, setShareOpen] = useState(false);
  const unlockRef = useRef<() => void>(() => undefined);
  useImperativeHandle(ref, () => ({ unlock: () => unlockRef.current() }), []);
  const [view, setView] = useState<'leagues' | 'exposure'>('leagues');
  // Failed leagues the person removed from here ("Not your league? Remove").
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const removeFailedLeague = useCallback(async (leagueId: string): Promise<boolean> => {
    const result = await api.removeSavedLeague(leagueId);
    if (!result.ok) return false;
    setRemovedIds((prev) => [...prev, leagueId]);
    invalidateSavedLeagues();
    return true;
  }, []);

  // The persisted AsyncStorage cache restores asynchronously — gating on it
  // (same convention as DashboardScreen) keeps this query from firing (and
  // racing/overwriting) before last session's cached response has been
  // hydrated back into the in-memory QueryClient.
  const isRestoring = useIsRestoring();
  // Progressive load (lib/portfolioProgress.ts): the cheap saved-leagues
  // index is the only thing the full-screen spinner waits on; each league's
  // own row is a separate query fired concurrently, so rows replace their
  // skeletons as they arrive instead of the whole screen waiting on the
  // slowest league (and the requests spread across the API's worker
  // processes instead of sharing one).
  const indexQuery = useQuery({
    queryKey: queryKeys.portfolioIndex(),
    // An answer that says the saved leagues could not be read is a failed read (the last good list stays, a retry is offered),
    // never "No saved leagues yet".
    queryFn: async ({ signal }) => requireReadableSavedLeagues(await api.getPortfolioIndex(signal)),
    enabled: !isRestoring,
  });
  const index = indexQuery.data ?? null;
  const savedLeagues = index?.is_premium ? index.saved_leagues ?? [] : [];
  // Per-league rows come from lib/portfolioLoader.ts (bounded concurrency,
  // headline first then signals, only the first screenful until the list
  // scrolls). Stale-while-revalidate: a league whose last COMPLETE row is in
  // the (persisted) query cache paints from it at once; a row younger than
  // PORTFOLIO_FRESH_MS is left alone, an older one is revalidated in place and
  // a failed revalidation never blanks it.
  const queryClient = useQueryClient();
  const [leagueStates, setLeagueStates] = useState<Record<string, PortfolioLeagueState>>({});
  const loaderRef = useRef<LeagueLoader | null>(null);
  const savedLeaguesKey = savedLeagues.map((league) => league.league_id).join('|');
  useEffect(() => {
    if (isRestoring || savedLeagues.length === 0) {
      setLeagueStates({});
      return;
    }
    const initial: Record<string, PortfolioLeagueState> = {};
    const warm: string[] = [];
    const skip: string[] = [];
    for (const league of savedLeagues) {
      const cached = queryClient.getQueryState<PortfolioLeagueResponse>(queryKeys.portfolioLeague(league.league_id));
      if (cached?.data && cached.data.league && !cached.data.signals_pending) {
        initial[league.league_id] = { status: 'success', data: cached.data };
        (Date.now() - cached.dataUpdatedAt < PORTFOLIO_FRESH_MS ? skip : warm).push(league.league_id);
      } else {
        initial[league.league_id] = { status: 'pending' };
      }
    }
    setLeagueStates(initial);
    const loader = startLeagueLoader({
      leagueIds: savedLeagues.map((league) => league.league_id),
      warm,
      skip,
      load: (leagueId, signal, phase) => api.getPortfolioLeague(leagueId, signal, phase === 'headline'),
      onState: (leagueId, state) => {
        setLeagueStates((prev) => ({ ...prev, [leagueId]: state }));
        if (state.status === 'success' && state.data.league && !state.data.signals_pending) {
          queryClient.setQueryData(queryKeys.portfolioLeague(leagueId), state.data);
        }
      },
    });
    loaderRef.current = loader;
    return () => {
      loader.abort();
      loaderRef.current = null;
    };
    // savedLeagues is derived from the index; its ids are the real dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRestoring, savedLeaguesKey, queryClient]);
  const retryLeague = useCallback((leagueId: string) => loaderRef.current?.retry(leagueId), []);
  const unlockMoreLeagues = useCallback(() => loaderRef.current?.unlock(), []);
  unlockRef.current = unlockMoreLeagues;
  const [shareRequested, setShareRequested] = useState(false);
  const requestShare = useCallback(() => {
    setShareRequested(true);
    loaderRef.current?.unlockAll();
  }, []);

  const composed = index ? composePortfolio(index, leagueStates) : null;
  const composedSettled = composed?.settled ?? false;
  useEffect(() => {
    if (shareRequested && composedSettled) {
      setShareRequested(false);
      setShareOpen(true);
    }
  }, [shareRequested, composedSettled]);
  // No index at all yet (neither a persisted cache hit nor a prior in-memory
  // fetch) is the one case that still needs a blank-slate spinner — once
  // any data exists, it paints immediately and a failed background refetch
  // (e.g. a focus refresh after the 30s staleTime window) never blanks it.
  const loading = isRestoring || indexQuery.isPending;
  const error =
    indexQuery.isError && !index
      ? indexQuery.error instanceof SavedLeaguesUnreadableError
        ? SAVED_LEAGUES_UNAVAILABLE_COPY.message
        : toUserErrorMessage(indexQuery.error, 'Failed to load your portfolio.')
      : null;

  const openLeague = useCallback(
    (league: PortfolioLeague) => {
      void setLastLeague({ leagueId: league.league_id, leagueName: league.league_name });
      navigation.navigate('Dashboard', { leagueId: league.league_id, leagueName: league.league_name });
    },
    [navigation],
  );

  const openPlayer = useCallback(
    (league: PortfolioLeague, player: SignalPlayer) => {
      openQuickView({
          player_id: player.player_id,
          name: player.name,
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
        }, { leagueId: league.league_id, leagueName: league.league_name });
    },
    [navigation],
  );

  // Instant shell (skeleton rows of the final row height); the branded
  // spinner only if the first paint is still empty after the delay, and it
  // goes away the moment the index arrives.
  const showSplash = useDelayedFlag(loading, PORTFOLIO_SPLASH_DELAY_MS);
  if (loading) {
    if (showSplash) return <SkeletonPage label="Your standing" layout="dashboard" style={styles.embedded} />;
    return (
      <View testID="portfolio-shell">
        {Array.from({ length: PORTFOLIO_SHELL_SKELETON_COUNT }, (_, position) => (
          <PortfolioLeagueSkeleton
            key={position}
            isFirst={position === 0}
            isLast={position === PORTFOLIO_SHELL_SKELETON_COUNT - 1}
            styles={styles}
          />
        ))}
      </View>
    );
  }

  if (error) {
    return <ErrorState compact title="Couldn't load your standing" message={error} onRetry={() => void indexQuery.refetch()} />;
  }

  if (!index || !composed) return null;

  if (!index.is_premium) {
    return (
      <View style={styles.lockWrap}>
        <PortfolioFreeStanding />
        <PremiumLock
          feature="portfolio"
          title={index.upsell?.title ?? 'Your standing across every league is a Pro feature'}
          cta={index.upsell?.cta}
          description={
            index.upsell?.body ??
            'Upgrade to Pro to see your standing across every saved league in one place.'
          }
        />
      </View>
    );
  }

  // coridian_, 2026-10-19: a league stuck mid-draft (Sleeper doesn't assign
  // roster players until the whole draft completes) landed in the same
  // scary "Couldn't load" note as a genuine failure (no linked account,
  // league gone, Sleeper down). Split the two so a drafting league gets a
  // calm, informational note instead.
  const shownFailedLeagues = composed.failedLeagues.filter((league) => !removedIds.includes(league.league_id));
  const draftingLeagues = shownFailedLeagues.filter((league) => league.reason === 'empty_roster');
  // ESPN leagues have no Portfolio summary yet (modules/espn_leagues.py) —
  // informational, not a failure.
  const espnLeagues = shownFailedLeagues.filter((league) => league.reason === ESPN_NOT_SUPPORTED);
  const realFailedLeagues = shownFailedLeagues.filter(
    (league) => league.reason !== 'empty_roster' && league.reason !== ESPN_NOT_SUPPORTED,
  );
  const rows = composed.rows;

  if (rows.length === 0 && shownFailedLeagues.length === 0) {
    return (
      <EmptyState
        icon="layers-outline"
        title="No saved leagues yet"
        subtitle="Connect a league to see your standing, record, and top need or opportunity across every league here."
        actionLabel="Connect a league"
        onPressAction={() => navigation.navigate('Home', { openAddLeague: true })}
        secondaryLabel="Explore a sample league first"
        onPressSecondary={() => navigation.navigate('SampleLeague')}
      />
    );
  }

  return (
    <View>
      {indexQuery.isRefetchError ? <RefreshFailedStrip onRetry={() => void indexQuery.refetch()} /> : null}
      <View style={styles.infoNoteWrap}>
        <SegmentedTabBar
          options={[
            { key: 'leagues', label: 'Leagues', glyph: 'leagues' as const },
            { key: 'exposure', label: 'Exposure', glyph: 'exposure' as const },
          ]}
          active={view}
          onChange={setView}
        />
        {view === 'leagues' ? (
          <>
            <View style={styles.headerBlock}>
              <View style={styles.headerTop}>
                <View style={styles.headerTitleWrap}>
                  <SectionHeading title="Your standing" caption="Standing, record, and top need per league." info={<InfoMark label="Roster Power" glossary={['rosterPower']} />} />
                </View>
                {/* Share waits for every row: a share card of a half-loaded
                    portfolio would silently leave leagues out. Tapping it
                    releases the leagues below the fold and opens the preview
                    as soon as they have all loaded. */}
                {composed.leagues.length > 0 ? (
                  <PressableScale style={styles.shareButton} onPress={requestShare} hitSlop={8}>
                    <Ionicons name="share-outline" size={14} color={colors.textSecondary} />
                    <AppText style={styles.shareButtonText}>Share</AppText>
                  </PressableScale>
                ) : null}
              </View>
            </View>
            {draftingLeagues.length > 0 ? (
              <DraftingLeaguesNote leagues={draftingLeagues} colors={colors} styles={styles} onOpen={(league) => navigation.navigate('DraftCenter', { leagueId: league.league_id, leagueName: league.league_name, tab: 'live' })} />
            ) : null}
            {espnLeagues.length > 0 ? (
              <EspnLeaguesNote leagues={espnLeagues} colors={colors} styles={styles} onOpen={(league) => navigation.navigate('MyTeam', { leagueId: league.league_id, leagueName: league.league_name })} />
            ) : null}
            {realFailedLeagues.length > 0 ? (
              <FailedLeaguesNote leagues={realFailedLeagues} colors={colors} styles={styles} onRetry={retryLeague} onRemove={removeFailedLeague} />
            ) : null}
          </>
        ) : null}
      </View>
      {view === 'leagues'
        ? rows.map((item, position) =>
            item.kind === 'league' ? (
              <PortfolioLeagueCard
                key={item.league.league_id}
                league={item.league}
                signalsPending={item.signalsPending}
                isFirst={position === 0}
                isLast={position === rows.length - 1}
                colors={colors}
                styles={styles}
                onPress={() => openLeague(item.league)}
                onPressPlayer={openPlayer}
              />
            ) : (
              <PortfolioLeagueSkeleton
                key={item.league.league_id}
                league={item.league}
                isFirst={position === 0}
                isLast={position === rows.length - 1}
                styles={styles}
                onRetry={retryLeague}
              />
            ),
          )
        : <PortfolioExposurePanel />}
      <PortfolioSharePreviewModal
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        leagues={composed.leagues}
      />
    </View>
  );
});

export default PortfolioStanding;

function DraftingLeaguesNote({
  leagues,
  colors,
  styles,
  onOpen,
}: {
  leagues: PortfolioFailedLeague[];
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onOpen: (league: PortfolioFailedLeague) => void;
}) {
  return (
    <View style={styles.failedNote}>
      <Ionicons name="time-outline" size={14} color={colors.textSecondary} style={styles.failedNoteIcon} />
      <View style={styles.noteBody}>
        <AppText style={styles.failedNoteText}>
          {leagues.length === 1 ? 'Draft still in progress:' : 'Drafts still in progress:'} rosters will show up here
          once each draft finishes.
        </AppText>
        {leagues.map((league) => (
          <View key={league.league_id} style={styles.noteLeagueRow}>
            <AppText style={styles.failedNoteText} numberOfLines={1}>
              {league.league_name}
            </AppText>
            <PressableScale onPress={() => onOpen(league)} hitSlop={8} accessibilityRole="link">
              <TextWithArrow style={styles.linkTextSmall}>Watch live draft</TextWithArrow>
            </PressableScale>
          </View>
        ))}
      </View>
    </View>
  );
}

/** ESPN leagues have no Portfolio summary yet; same copy and per-league
 * "Open My Team" link as web-next's EspnLeaguesNote. Informational, not a failure. */
function EspnLeaguesNote({
  leagues,
  colors,
  styles,
  onOpen,
}: {
  leagues: PortfolioFailedLeague[];
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onOpen: (league: PortfolioFailedLeague) => void;
}) {
  return (
    <View style={styles.failedNote}>
      <View style={styles.failedNoteIcon}><Icon name="info" size="sm" color={colors.textSecondary} /></View>
      <View style={styles.noteBody}>
        <AppText style={styles.failedNoteText}>
          {importedLeaguesNote(leagues.map((league) => league.league_id))}
        </AppText>
        {leagues.map((league) => (
          <View key={league.league_id} style={styles.noteLeagueRow}>
            <AppText style={styles.failedNoteText} numberOfLines={1}>
              {league.league_name}
            </AppText>
            <PressableScale onPress={() => onOpen(league)} hitSlop={8} accessibilityRole="link">
              <TextWithArrow style={styles.linkTextSmall}>Open My Team</TextWithArrow>
            </PressableScale>
          </View>
        ))}
      </View>
    </View>
  );
}

function FailedLeaguesNote({
  leagues,
  colors,
  styles,
  onRetry,
  onRemove,
}: {
  leagues: PortfolioFailedLeague[];
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onRetry?: (leagueId: string) => void;
  onRemove: (leagueId: string) => Promise<boolean>;
}) {
  const plural = leagues.length === 1 ? 'league' : 'leagues';
  return (
    <View style={styles.failedNote}>
      <Ionicons name="alert-circle-outline" size={14} color={colors.textSecondary} style={styles.failedNoteIcon} />
      <View style={styles.noteBody}>
        <AppText style={styles.failedNoteText}>
          {`Couldn't load ${leagues.length} ${plural} right now. Everything else below is up to date.`}
        </AppText>
        {leagues.map((league) => (
          <View key={league.league_id} style={styles.noteLeagueRow}>
            <AppText style={styles.failedNoteText} numberOfLines={1}>
              {league.league_name}
            </AppText>
            {onRetry && (league.reason === 'unavailable' || league.reason === 'timed_out') ? (
              <PressableScale
                onPress={() => onRetry(league.league_id)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Try again, ${league.league_name}`}
              >
                <AppText style={[styles.failedNoteText, { color: colors.accent, fontWeight: '700' }]}>Try again</AppText>
              </PressableScale>
            ) : null}
            <ConfirmInPlace
              variant="button"
              mode="sheet"
              size="sm"
              buttonVariant="ghost"
              keepLabel="Keep it"
              label="Not your league? Remove"
              ariaLabel={`Remove ${league.league_name}`}
              prompt="Remove this league?"
              confirmLabel="Remove"
              errorText="Could not remove it. Try again."
              onConfirm={() => onRemove(league.league_id)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Placeholder row for a saved league whose summary is still loading —
 * same row container and header layout as PortfolioLeagueCard (identity
 * group + rank pill, then signal lines) so swapping the real row in
 * doesn't visibly jump the list. The league name is real (it comes from
 * the index), so it's shown instead of a bar.
 */
function PortfolioLeagueSkeleton({
  league,
  isFirst,
  isLast,
  styles,
  onRetry,
}: {
  league?: PortfolioSavedLeague;
  isFirst: boolean;
  isLast: boolean;
  styles: ReturnType<typeof createStyles>;
  onRetry?: (leagueId: string) => void;
}) {
  // A league's row can take a long time to build server-side; after a beat,
  // say so and offer a retry instead of an unexplained skeleton.
  const slow = useDelayedFlag(Boolean(league && onRetry), SLOW_LEAGUE_MS);
  return (
    <View
      accessibilityLabel={`Loading ${league ? league.league_name : 'your leagues'}`}
      style={[styles.row, isFirst && styles.rowFirst, isLast && styles.rowLast, !isLast && styles.rowDivider]}
    >
      <View style={styles.headerRow}>
        <View style={styles.identityGroup}>
          <SkeletonBlock width="55%" height={18} />
          {league ? (
            <AppText style={styles.leagueName} numberOfLines={1}>
              {league.league_name}
            </AppText>
          ) : (
            <SkeletonBlock width="40%" height={14} style={styles.skeletonGap} />
          )}
          <SkeletonBlock width="25%" height={12} style={styles.skeletonGap} />
        </View>
        <SkeletonBlock width={52} height={38} />
      </View>
      <View style={styles.skeletonSignals}>
        <SkeletonBlock width="85%" height={14} />
        <SkeletonBlock width="65%" height={12} />
        <SkeletonBlock width="80%" height={14} style={styles.skeletonGap} />
        <SkeletonBlock width="60%" height={12} />
      </View>
      {slow && league && onRetry ? (
        <View style={styles.slowRow}>
          <AppText style={styles.slowText}>Taking longer than usual…</AppText>
          <PressableScale onPress={() => onRetry(league.league_id)} accessibilityRole="button" accessibilityLabel={`Retry ${league.league_name}`}>
            <AppText style={styles.slowRetry}>Try again</AppText>
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
}

function PortfolioLeagueCard({
  league,
  signalsPending,
  isFirst,
  isLast,
  colors,
  styles,
  onPress,
  onPressPlayer,
}: {
  league: PortfolioLeague;
  /** Headline-first row: the signals are still being computed. */
  signalsPending: boolean;
  isFirst: boolean;
  isLast: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onPress: () => void;
  onPressPlayer: (league: PortfolioLeague, player: SignalPlayer) => void;
}) {
  const isChampion = league.power_rank === 1;
  const record = recordLabel(league);
  const { showRankBadge, metadata, rankText } = portfolioMetadata(record, league.power_rank, league.power_rank_tied);
  const valueRank = rosterValueRankLabel(league.roster_value_rank, league.roster_value_rank_tied);
  const topAsset = league.top_asset?.name ? league.top_asset : null;
  const winFill = winShare(league.wins, league.losses, league.ties);
  const showHealthFlag = Boolean(league.health_flag) && league.health_flag !== 'Stable';
  // Quick-glance signals for this league: whichever are genuinely true
  // right now (never padded). Falls back to the single top_item for a
  // response that predates top_items.
  const signals = league.top_items?.length ? league.top_items : league.top_item ? [league.top_item] : [];
  const meta = categoryMeta(colors);

  return (
    <FadeInView>
      <View style={[styles.row, isFirst && styles.rowFirst, isLast && styles.rowLast, !isLast && styles.rowDivider]}>
        <PressableScale onPress={onPress} accessibilityRole="button">
          <View style={styles.headerRow}>
            {/* Same Sleeper team avatar the website's league card shows. */}
            <TeamAvatar avatarId={league.team_avatar_url} name={league.team_name} size={32} />
            <View style={styles.identityGroup}>
              <AppText style={styles.teamName}>
                {league.team_name || 'Unclaimed team'} in {league.league_name}
              </AppText>
              {metadata ? <AppText style={styles.record}>{metadata}</AppText> : null}
              {valueRank ? <AppText style={styles.valueRank} testID="portfolio-value-rank">{valueRank}</AppText> : null}
            </View>
            {showRankBadge ? (
              <ToneBadge label={rankText} color={colors.premium} icon={isChampion ? 'trophy' : undefined} />
            ) : null}
          </View>
          {winFill !== null ? <PercentileBar percentile={winFill * 100} /> : null}
          {showHealthFlag ? (
            <ToneBadge label={league.health_flag} color={colors.warning} style={styles.healthBadge} />
          ) : null}
        </PressableScale>
        {topAsset ? (
          <PlayerTap player={{ id: topAsset.player_id, name: topAsset.name ?? '', position: topAsset.position, team: topAsset.team, tier: topAsset.tier }}>
          <View style={styles.topAssetRow} testID="portfolio-top-asset">
            <PlayerAvatarSlot player={{ id: topAsset.player_id, name: topAsset.name ?? '', position: topAsset.position, team: topAsset.team, tier: topAsset.tier }} tier="row" />
            <AppText style={styles.topAssetKicker}>TOP ASSET</AppText>
            <AppText style={styles.topAssetName}>{topAsset.name}</AppText>
            {topAsset.position ? <PositionBadge position={topAsset.position} /> : null}
          </View>
          </PlayerTap>
        ) : null}
        {signals.length > 0 ? (
          <View>
            {signals.map((item, index) => (
              <PortfolioSignal
                key={item.recommendation_id || `${item.category}-${index}`}
                item={item}
                showDivider={index > 0}
                styles={styles}
                label={(meta[item.category] ?? meta.watch).label}
                color={(meta[item.category] ?? meta.watch).color}
                onPressPlayer={(player) => onPressPlayer(league, player)}
              />
            ))}
          </View>
        ) : signalsPending ? (
          <View style={styles.skeletonSignals} accessibilityLabel="Loading signals">
            <SkeletonBlock width="85%" height={14} />
            <SkeletonBlock width="65%" height={12} />
          </View>
        ) : (
          <AppText style={styles.emptySignals}>Open this league to see what to do today.</AppText>
        )}
        <PressableScale onPress={onPress} hitSlop={8} accessibilityRole="link" style={styles.openLink}>
          <TextWithArrow style={styles.linkText} numberOfLines={1}>
            Open {league.league_name} Dashboard
          </TextWithArrow>
        </PressableScale>
      </View>
    </FadeInView>
  );
}

/** One quick-glance signal: category pill, headline (+ reason), then the
 * real player identities (headshot, position, tier ring) it names. */
function PortfolioSignal({
  item,
  showDivider,
  label,
  color,
  styles,
  onPressPlayer,
}: {
  item: DashboardItem;
  showDivider: boolean;
  label: string;
  color: string;
  styles: ReturnType<typeof createStyles>;
  onPressPlayer: (player: SignalPlayer) => void;
}) {
  if (!item.headline && !item.reason) return null;
  return (
    <View style={[styles.signal, showDivider && styles.signalDivider]}>
      <View style={styles.signalTextRow}>
        <ToneBadge label={label} color={color} size="xs" />
        <View style={styles.signalText}>
          {item.headline ? <AppText style={styles.signalHeadline}>{item.headline}</AppText> : null}
          {showSignalReason(item) ? <AppText style={styles.signalReason}>{item.reason}</AppText> : null}
        </View>
      </View>
      <BriefingItemPlayers item={item} onPressPlayer={onPressPlayer} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    embedded: { paddingHorizontal: 0 },
    lockWrap: { gap: spacing.md },
    infoNoteWrap: { marginBottom: spacing.md, gap: spacing.sm },
    headerBlock: { gap: spacing.xs },
    headerTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
    headerTitleWrap: { flex: 1 },
    linkText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    linkTextSmall: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    noteBody: { flex: 1, gap: spacing.xs },
    noteLeagueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    openLink: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 44,
      marginTop: spacing.sm,
      marginBottom: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radii.sm,
      backgroundColor: `${colors.accent}1A`,
    },
    emptySignals: { fontSize: FS.bodySm, color: colors.textTertiary, paddingVertical: spacing.sm },
    signal: { paddingTop: spacing.sm, gap: spacing.xs },
    signalDivider: { marginTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
    signalTextRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    signalText: { flex: 1, gap: 2 },
    signalHeadline: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    signalReason: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 18 },
    shareButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.glassBorder,
    },
    shareButtonText: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
      backgroundColor: colors.background,
    },
    error: { color: colors.danger, textAlign: 'center' },
    failedNote: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
      backgroundColor: colors.badgeBackground,
      borderRadius: radii.sm,
      padding: spacing.sm,
    },
    failedNoteIcon: { marginTop: 1 },
    failedNoteText: { flex: 1, fontSize: FS.label, color: colors.textSecondary, lineHeight: 18 },
    row: {
      backgroundColor: colors.glass,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
      // Same reserved height for the real row and its skeleton: no jump on fill-in.
      minHeight: PORTFOLIO_ROW_MIN_HEIGHT,
      paddingBottom: spacing.xs,
      marginBottom: spacing.md,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderRadius: radii.md,
      borderColor: colors.glassBorder,
    },
    // Each league is its own module with a gap between, like the website
    // (coridian_, 2026-10-24); kept as no-ops so the call sites stay simple.
    rowFirst: {},
    rowLast: { marginBottom: 0 },
    rowDivider: {},
    headerRow: { flexDirection: 'row', alignItems: 'flex-start', paddingBottom: spacing.xs },
    identityGroup: { flex: 1, marginHorizontal: spacing.sm },
    teamName: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
    leagueName: { fontSize: FS.label, color: colors.textSecondary, marginTop: 1 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
    record: { fontSize: FS.label, color: colors.textTertiary, marginTop: spacing.xs },
    valueRank: { fontSize: FS.label, color: colors.textTertiary },
    topAssetRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
    topAssetKicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    topAssetName: { flexShrink: 1, fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    healthBadge: { alignSelf: 'flex-start', marginTop: spacing.xs },
    skeletonGap: { marginTop: spacing.xs },
    slowRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.md },
    slowText: { color: colors.textTertiary, fontSize: FS.bodySm },
    slowRetry: { color: colors.accent, fontSize: FS.bodySm, fontWeight: '700' },
    skeletonSignals: { gap: spacing.xs, paddingBottom: spacing.md },
  });
}
