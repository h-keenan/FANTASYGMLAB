import { EMPTY_COPY } from '../lib/pageCopy';
import { tradeIdeaKey, tradeIdeaKeys } from '../lib/tradeIdeaKey';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import FreshnessLabel from '../components/FreshnessLabel';
import { useFocusEffect, useRoute, useScrollToTop } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import Button from '../components/Button';
import AnimatedCard from '../components/AnimatedCard';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import NotReadyState from '../components/NotReadyState';
import { tradeHubReasonMessage } from '../lib/notReadyPages';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import MeterRow, { CONFIDENCE_LEVELS } from '../components/ConfidenceMeter';
import DraftPickAssetRow from '../components/DraftPickAssetRow';
import GridBackground from '../components/GridBackground';
import FilterDropdownButton from '../components/FilterDropdownButton';
import { RowEnter } from '../components/Enter';
import TradeHeroCard from '../components/TradeHeroCard';
import { LargeTitle, SectionTitle } from '../components/TitleKit';
import { TRADE_HUB_COPY } from '../lib/tradeHeroView';
import TeamAvatar from '../components/TeamAvatar';
import InfoMark, { type InfoMarkLegendItem } from '../components/InfoMark';
import FreeLimitNote from '../components/FreeLimitNote';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { tradeHubInfoLines } from '../lib/beginnerScreenHelp';
import { applyChip, hubChips, ideaPositions, isChipActive, type HubFilter } from '../lib/tradeHubChips';
import SkeletonBlock, { SkeletonRow } from '../components/Skeleton';
import ManagerTendenciesChips from '../components/ManagerTendenciesChips';
import DeadlineCard from '../components/DeadlineCard';
import TradeHubHoldCard from '../components/TradeHubHoldCard';
import MultiTeamIdeasSection from '../components/MultiTeamIdeasSection';
import { isEspnLeagueId } from '../lib/leaguePlatform';
import { useLatestGate } from '../lib/useLatestGate';
import { useHeaderContext } from '../lib/headerChips';
import { usePullRefresh } from '../lib/usePullRefresh';
import { tradeIdeaInvolvesPlayer } from '../lib/tradeIdeaTarget';
import { TRADE_HUB_UPGRADE_LABEL, tradeHubGateBody, tradeHubGateTitle } from '../lib/tradeHubGate';
import { impactTagConfig, tradeIdeaListItem, type ImpactTagKey } from '../components/TradeIdeaCard';
import { TradeListRow } from '../components/TradeCard';
import TradeSharePreviewModal from '../components/TradeSharePreviewModal';
import TradeValueBar from '../components/TradeValueBar';
import TradeValueHero from '../components/TradeValueHero';
import ValueSignalsCard from '../components/ValueSignalsCard';
import ValuesCredit from '../components/ValuesCredit';
import {
  type AllTradesEntitlement,
  type DraftPickAsset,
  type PresentationAsset,
  type RankedPlayer,
  type TeamStrategy,
  type TradeWindow,
  type TradeHubEntitlement,
  type TradeHubHold,
  type TradeIdea,
  type TradeVerdict,
  type ValuationLens,
} from '../lib/api';
import { api, type DashboardResponse } from '../lib/api';
import { trackUse } from '../lib/analytics';
import { toUserErrorMessage } from '../lib/errorMessages';
import { adsAvailable, showRewardedAd } from '../lib/ads';
import { useDensity } from '../context/DensityContext';
import { useGmStance } from '../context/GmStanceContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { useOrbClearance } from '../lib/orbLayout';
import { setSeenTradeIdeaCount } from '../lib/tradeHubSeen';
import { dashboardTradeIdeaCount } from '../lib/tradeIdeaDot';
import { queryClient } from '../lib/queryClient';
import { queryKeys } from '../lib/queryKeys';
import { radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { SheetModal, SheetScrollView, SwipeDismissCard } from '../components/SwipeDismissSheet';
import Animated from 'react-native-reanimated';
import { useFooterScrollHandler } from '../lib/footerScrollUI';

/**
 * Stand-in for a loading `TradeIdeaCard` — partner row (avatar + name/value
 * shape) plus a value-bar-shaped line, inside the same bordered card chrome
 * `TradeIdeaCard` itself renders in. Replaces the bare `ActivityIndicator`
 * that used to float alone above an otherwise-empty FlatList while the
 * first page of ideas was still loading (nothing below the header/tabs
 * hints at trade cards being on the way).
 */
function TradeIdeaSkeletonCard() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.card, styles.skeletonCard]}>
      <SkeletonRow />
      <SkeletonBlock height={36} style={styles.skeletonValueBlock} />
    </View>
  );
}

// Prop-driven now (TradesScreen owns the single `Trades` route and hosts
// this screen as one of its tabs) — leagueId/leagueName/navigation arrive as
// plain props instead of via route.params, but `navigation` is still the
// real root-stack navigation prop, used exactly as before for PlayerDetail/
// PickDetail/Paywall/TradeHistory.
type TradeHubNavigation = NativeStackNavigationProp<RootStackParamList>;

interface Props {
  leagueId: string;
  leagueName: string;
  navigation: TradeHubNavigation;
  /** GM Plan "View details": the idea whose package holds this player opens highlighted. */
  highlightPlayerId?: string;
  /** The navigation that opened the tab: a repeat open of the same idea scrolls to it again. */
  presetToken?: unknown;
  /** Space the first row leaves for the header when the list scrolls under it (0 when something else already does). */
  topInset?: number;
  /** Whether the Ideas pane is the one showing (the Trades page keeps all three panes mounted); its header fact only shows then. Default true. */
  active?: boolean;
}

/**
 * How long a loaded set of ideas counts as fresh when the Hub regains focus. The server read is heavy and cached on the server,
 * so the screen re-asks no sooner than this; a pull always re-asks.
 */
const IDEAS_FRESH_MS = 3 * 60_000;


const DEADLINE_PASSED_MESSAGE = 'Trade deadline has passed; trades reopen after the season.';

export default function TradeHubScreen({ leagueId, leagueName, navigation, highlightPlayerId, presetToken, topInset = 0, active = true }: Props) {
  const orbClearance = useOrbClearance();
  const routeKey = useRoute().key;

  const { colors } = useThemeMode();
  const copy = useExperienceCopy();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Read-only here: the header's GmStanceHeaderButton is the only place
  // stance is changed, and a change there re-runs `load` through this.
  const { strategy, loaded: stanceLoaded } = useGmStance(leagueId);
  const [ideas, setIdeas] = useState<TradeIdea[] | null>(null);
  const [entitlement, setEntitlement] = useState<TradeHubEntitlement | null>(null);
  const [notReadyReason, setNotReadyReason] = useState<string | null>(null);
  const [hold, setHold] = useState<TradeHubHold | null>(null);
  const [postureSentence, setPostureSentence] = useState('');
  const [tradeWindow, setTradeWindow] = useState<TradeWindow | undefined>(undefined);
  const [teamStrategy, setTeamStrategy] = useState<string | undefined>(undefined);
  const [staleAsOf, setStaleAsOf] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // A re-read that failed while ideas are on screen: the ideas stay and a small strip offers Retry (lib/loadState.ts).
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const ideasRef = useRef<TradeIdea[] | null>(null);
  const [adUnlocks, setAdUnlocks] = useState(0);
  const [watchingAd, setWatchingAd] = useState(false);
  // Filter chips in TradeHubFilters (null = "All" / the Trade Ideas total
  // tile). Client-side only — filters the same `ideas` the summary row
  // already counted, never re-requests or re-ranks anything.
  const [impactFilter, setImpactFilter] = useState<ImpactTagKey | null>(null);
  const [positionFilter, setPositionFilter] = useState<string | null>(null);
  const { lens, lensReady } = useValuationLens(leagueId);

  // "All Trades" — the concept sheet's second Trade Hub tab: browse ideas
  // across every roster in the league, not just the caller's own. Kept as
  // fully separate state from "For You" above rather than reusing `ideas`,
  // since it's paginated (Load More) and never gets the ad-unlock gate
  // "For You" has — it has its own cumulative free-tier cap instead.
  const [viewMode, setViewMode] = useState<'for_you' | 'all_trades'>('for_you');
  const [allTradesIdeas, setAllTradesIdeas] = useState<TradeIdea[]>([]);
  const [allTradesCursor, setAllTradesCursor] = useState(0);
  const [allTradesHasMore, setAllTradesHasMore] = useState(false);
  const [allTradesEntitlement, setAllTradesEntitlement] = useState<AllTradesEntitlement | null>(null);
  const [allTradesLoading, setAllTradesLoading] = useState(false);
  const [allTradesLoadingMore, setAllTradesLoadingMore] = useState(false);
  const [allTradesError, setAllTradesError] = useState<string | null>(null);
  // A failed Load More: shown at the button, the ideas already shown stay.
  const [allTradesMoreError, setAllTradesMoreError] = useState<string | null>(null);
  const [allTradesStarted, setAllTradesStarted] = useState(false);

  // One ticket per request: a lens, stance or league change retires the earlier request so a slow answer cannot overwrite the new one.
  const ideasGate = useLatestGate();
  const loadedAt = useRef(0);
  const allTradesGate = useLatestGate();

  const load = useCallback(
    async (nextStrategy: TeamStrategy | 'auto', nextAdUnlocks: number, nextLens: ValuationLens, quiet = false) => {
      const isCurrent = ideasGate.begin();
      // A quiet re-read (focus, pull) keeps the ideas on screen instead of swapping them for skeletons.
      if (!quiet) {
        // A new subject (stance, lens, first load): the earlier ideas are not this subject's, so start over.
        ideasRef.current = null;
        setIdeas(null);
        setLoading(true);
      } else setUpdating(true);
      setError(null);
      setRefreshFailed(false);
      try {
        const result = await api.getTradeHubIdeas(leagueId, nextStrategy, nextAdUnlocks, nextLens);
        if (!isCurrent()) return;
        loadedAt.current = Date.now();
        setStaleAsOf(result.sleeper_data_as_of ?? null);
        setHold(result.hold ?? null);
        setPostureSentence(result.posture_sentence ?? '');
        setTradeWindow(result.trade_window);
        setTeamStrategy(result.team_strategy);
        if (result.reason) {
          setNotReadyReason(result.reason);
          ideasRef.current = null;
          setIdeas(null);
          setEntitlement(null);
        } else {
          setNotReadyReason(null);
          ideasRef.current = result.ideas;
          setIdeas(result.ideas);
          setEntitlement(result.entitlement ?? null);
          // Stored in the unit the app menu's glyph compares (the Today read's trade count, lib/tradeIdeaDot.ts), so a viewed hub clears it.
          const live = dashboardTradeIdeaCount(queryClient.getQueryData<DashboardResponse>(queryKeys.dashboard(leagueId, nextLens)));
          void setSeenTradeIdeaCount(leagueId, live ?? result.ideas.length);
        }
      } catch (err) {
        if (isCurrent()) {
          // With ideas on screen a failed re-read keeps them (a strip with Retry); the error is for a page with nothing to show.
          if (ideasRef.current) setRefreshFailed(true);
          else setError(toUserErrorMessage(err, 'Failed to load Trade Hub ideas.'));
        }
      } finally {
        if (isCurrent()) {
          setLoading(false);
          setUpdating(false);
        }
      }
    },
    [ideasGate, leagueId],
  );

  // strategy=auto: the server resolves the declared stance itself (web does
  // the same), so the first fetch never waits on the stance fetch. A later
  // stance *change* still reloads; the initial unloaded -> loaded settle of
  // the stance context does not (the server already used that stance).
  const settledStrategy = stanceLoaded ? strategy : null;
  const listRef = useRef<FlatList<any>>(null);
  const footerScroll = useFooterScrollHandler(); // hide/show of the footer decided on the UI thread
  // Tapping the active Trades tab scrolls this list to the top (the tab navigator's tabPress).
  useScrollToTop(listRef);
  const lastSettledStrategy = useRef<TeamStrategy | null>(null);
  const hasRequested = useRef(false);
  useEffect(() => {
    // Ideas are read under the league's own lens; wait until it is known so a redraft league never shows Dynasty ideas first.
    if (!lensReady) return;
    const previous = lastSettledStrategy.current;
    lastSettledStrategy.current = settledStrategy;
    const isInitialSettle = hasRequested.current && previous === null && settledStrategy !== null;
    hasRequested.current = true;
    if (isInitialSettle) return;
    setAdUnlocks(0);
    setImpactFilter(null);
    setPositionFilter(null);
    void load('auto', 0, lens);
  }, [load, settledStrategy, lens, lensReady]);

  const onWatchAd = useCallback(async () => {
    if (watchingAd) return;
    setWatchingAd(true);
    const earned = await showRewardedAd();
    setWatchingAd(false);
    if (!earned) return;
    const next = adUnlocks + 1;
    setAdUnlocks(next);
    // Quiet: the board, hero and filters stay while the extra ideas load.
    void load('auto', next, lens, true);
  }, [adUnlocks, load, watchingAd, lens]);

  const loadAllTrades = useCallback(
    async (options: { reset: boolean }) => {
      // A "load more" never starts while the first page is still loading: it would retire that request and append to nothing.
      if (!options.reset && allTradesLoading) return;
      const isCurrent = allTradesGate.begin();
      const cursor = options.reset ? 0 : allTradesCursor;
      const shownCount = options.reset ? 0 : allTradesIdeas.length;
      if (options.reset) {
        setAllTradesLoading(true);
      } else {
        setAllTradesLoadingMore(true);
      }
      setAllTradesError(null);
      setAllTradesMoreError(null);
      try {
        const result = await api.getAllTrades(leagueId, {
          strategy,
          lens,
          cursor,
          pageSize: 3,
          shownCount,
        });
        if (!isCurrent()) return;
        setAllTradesIdeas((prev) => (options.reset ? result.ideas : [...prev, ...result.ideas]));
        setAllTradesCursor(result.next_cursor);
        setAllTradesHasMore(result.has_more);
        setAllTradesEntitlement(result.entitlement);
      } catch (err) {
        if (isCurrent()) {
          const message = toUserErrorMessage(err, 'Failed to load All Trades.');
          // Load More failing keeps the ideas and shows at the button; only the first page failing is the page error.
          if (options.reset) setAllTradesError(message);
          else setAllTradesMoreError(message);
        }
      } finally {
        if (isCurrent()) {
          setAllTradesLoading(false);
          setAllTradesLoadingMore(false);
        }
      }
    },
    [allTradesGate, allTradesLoading, leagueId, strategy, lens, allTradesCursor, allTradesIdeas.length],
  );

  // Pull to refresh re-asks for whichever view is showing; coming back to the Hub re-asks only once the ideas are older than the
  // freshness window (the Trades tabs stay mounted, so a traded or dropped player would otherwise stay in a card).
  // The header's quick fact, the same one as web's: how many ideas are waiting.
  const ideaCount = ideas?.length ?? 0;
  useHeaderContext(routeKey, active && ideaCount > 0 ? [{ key: 'ideas', text: `${ideaCount} trade ${ideaCount === 1 ? 'idea' : 'ideas'}` }] : []);
  const pull = usePullRefresh(() => (viewMode === 'for_you' ? load('auto', adUnlocks, lens, true) : loadAllTrades({ reset: true })));
  useFocusEffect(
    useCallback(() => {
      if (!lensReady || viewMode !== 'for_you' || loadedAt.current === 0) return;
      if (Date.now() - loadedAt.current >= IDEAS_FRESH_MS) void load('auto', adUnlocks, lens, true);
      // adUnlocks is read as of this focus, not a trigger.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load, lens, lensReady, viewMode]),
  );

  const onSelectAllTrades = useCallback(() => {
    setViewMode('all_trades');
    if (!allTradesStarted) {
      setAllTradesStarted(true);
      void loadAllTrades({ reset: true });
    }
    // loadAllTrades is a dependency: it closes over the current lens and stance, and a stale copy loaded All Trades for the old lens.
  }, [allTradesStarted, loadAllTrades]);

  // Strategy/lens changed while All Trades has already been viewed once —
  // start over from the first page rather than silently keep stale ideas
  // generated under the old stance/lens.
  useEffect(() => {
    if (!allTradesStarted) return;
    setAllTradesIdeas([]);
    setAllTradesCursor(0);
    setAllTradesHasMore(false);
    void loadAllTrades({ reset: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategy, lens]);

  const isForYou = viewMode === 'for_you';
  // The deadline-passed state applies to the whole league, so it also
  // replaces All Trades' empty state rather than only For You's.
  const showNotReady = Boolean(notReadyReason && (isForYou || notReadyReason === 'trade_deadline_passed'));
  const activeLoading = isForYou ? loading : allTradesLoading;
  const activeError = isForYou ? error : allTradesError;
  // The filter chips filter this same `ideas` list by impact_tag —
  // client-side only, same data, same ranking, just a narrower view of it.
  const filteredIdeas = useMemo(() => {
    if (!ideas || (!impactFilter && !positionFilter)) return ideas;
    return ideas.filter(
      (idea) =>
        (!impactFilter || idea.impact_tag === impactFilter) &&
        (!positionFilter || ideaPositions(idea).includes(positionFilter)),
    );
  }, [ideas, impactFilter, positionFilter]);
  // The top visible idea is the hero; the list holds the rest under "More ideas".
  const heroIdea = isForYou && !activeLoading && !activeError && !notReadyReason ? filteredIdeas?.[0] ?? null : null;
  const activeData = isForYou
    ? activeLoading || activeError || notReadyReason
      ? []
      : (filteredIdeas ?? []).slice(heroIdea ? 1 : 0)
    : allTradesIdeas;
  const activeKeys = tradeIdeaKeys(activeData);

  // Bring the highlighted idea into view once the list holds it (the hero sits at the top already).
  const highlightIndex = useMemo(() => {
    if (!highlightPlayerId || !isForYou) return -1;
    return activeData.findIndex((idea) => tradeIdeaInvolvesPlayer(idea, highlightPlayerId));
  }, [activeData, highlightPlayerId, isForYou]);
  useEffect(() => {
    if (highlightIndex < 0) return;
    const timer = setTimeout(() => listRef.current?.scrollToIndex({ index: highlightIndex, viewPosition: 0.15, animated: true }), 350);
    return () => clearTimeout(timer);
  }, [highlightIndex, presetToken]);
  // Opened for one idea (Today, the deadline card, GM Plan) that the board no longer holds: say so, show the board.
  const ideaNotFound = Boolean(
    highlightPlayerId && isForYou && ideas && !loading && !error && !notReadyReason && !ideas.some((idea) => tradeIdeaInvolvesPlayer(idea, highlightPlayerId)),
  );
  const impactFilterActiveWithNoResults = Boolean(
    isForYou && (impactFilter || positionFilter) && ideas && ideas.length > 0 && filteredIdeas && filteredIdeas.length === 0,
  );

  const sectionTitleNode = (
          <SectionTitle
            icon="hub"
            topic="trades"
    right={
      <InfoMark
        label={isForYou ? 'your trade ideas' : 'all trades'}
        lines={[
          isForYou
            ? 'Trust check: every idea is re-verified against your league’s live rosters right before it’s shown, so it can never suggest a player who’s since been traded, dropped, or picked up elsewhere.'
            : 'Real ideas across every roster in the league, not just yours.',
          isForYou ? copy.help('tradeHubPosture') : null,
        ]}
        legend={isForYou ? impactLegend(colors) : undefined}
      />
    }
  >
    {isForYou ? (heroIdea ? TRADE_HUB_COPY.moreIdeas : 'Your trade ideas') : TRADE_HUB_COPY.allTrades}
  </SectionTitle>
  );

  return (
    <View style={styles.root}>
      <GridBackground />
      <Animated.FlatList
      onScroll={footerScroll}
      scrollEventThrottle={16}
      refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} progressViewOffset={topInset} tintColor={colors.textSecondary} />}
      ref={listRef as any}
      style={styles.container}
      data={activeData}
      // The idea's own identity, not its position: opening a card, then a reload or filter, never moves its open state to another idea.
      keyExtractor={(_, index) => activeKeys[index] ?? String(index)}
      // The first screen shows the hero idea and a few cards; the rest render in small batches as the list is scrolled.
      onScrollToIndexFailed={() => undefined}
      initialNumToRender={3}
      maxToRenderPerBatch={3}
      windowSize={7}
      contentContainerStyle={[styles.content, { paddingBottom: orbClearance }, topInset > 0 && { paddingTop: topInset }]}
      ListHeaderComponent={
        <View>
          <View style={styles.viewModeRow}>
            <View style={styles.titleWithInfo}>
              <LargeTitle>{TRADE_HUB_COPY.title}</LargeTitle>
              <InfoMark label="Trade Hub" lines={tradeHubInfoLines(copy, postureSentence)} />
            </View>
            {/* One small control (not a second tab row): the same two views, picked from a short sheet. */}
            <FilterDropdownButton<string>
              select
              label="Show trades"
              options={[TRADE_HUB_COPY.forYou, TRADE_HUB_COPY.allTrades]}
              value={isForYou ? TRADE_HUB_COPY.forYou : TRADE_HUB_COPY.allTrades}
              onChange={(next) => (next === TRADE_HUB_COPY.forYou ? setViewMode('for_you') : onSelectAllTrades())}
              testID="trade-hub-view-select"
            />
          </View>
          {refreshFailed && isForYou ? <RefreshFailedStrip onRetry={() => void load('auto', adUnlocks, lens, true)} /> : null}
          {updating && isForYou ? <AppText style={styles.updatingNote}>Updating your ideas...</AppText> : null}
          {ideaNotFound ? (
            <AppText style={styles.updatingNote} testID="trade-idea-not-found">
              That trade idea is no longer on your board. Here are your current ideas.
            </AppText>
          ) : null}
          {staleAsOf ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={staleAsOf} /> : null}
          {heroIdea ? (
            <TradeHeroCard key={tradeIdeaKey(heroIdea)} idea={heroIdea} leagueId={leagueId} leagueName={leagueName} navigation={navigation} highlighted={tradeIdeaInvolvesPlayer(heroIdea, highlightPlayerId)} />
          ) : null}
          {isForYou && !activeLoading && !activeError && !notReadyReason && ideas && ideas.length > 0 ? (
            <TradeHubFilters
              ideas={ideas}
              filter={{ impact: impactFilter, position: positionFilter }}
              onChange={(next) => {
                const kind = next.impact !== impactFilter ? 'impact' : 'position';
                trackUse('trade_hub_filters', 'filter_changed', {
                  props: { item_kind: kind, result: (kind === 'impact' ? next.impact : next.position) || 'all' },
                });
                setImpactFilter(next.impact);
                setPositionFilter(next.position);
              }}
            />
          ) : null}
          {isForYou && !activeLoading && !activeError && !notReadyReason && entitlement ? (
            <FreeLimitNote
              kind="window"
              noun="trade ideas"
              limit={entitlement.free_limit}
              total={entitlement.approved_count}
              shown={entitlement.visible_count}
              isPremium={entitlement.is_premium}
            />
          ) : null}
          {isForYou && !activeLoading && !activeError ? (
            <DeadlineCard window={tradeWindow} strategy={teamStrategy} />
          ) : null}
          {isForYou && !activeLoading && !activeError && hold ? (
            <TradeHubHoldCard hold={hold} ideaCount={ideas?.length ?? 0} />
          ) : null}
          {!heroIdea || activeData.length > 0 ? sectionTitleNode : null}
          {activeLoading ? (
            <View style={styles.skeletonWrap}>
              <TradeIdeaSkeletonCard />
              <TradeIdeaSkeletonCard />
              <TradeIdeaSkeletonCard />
            </View>
          ) : null}
          {activeError ? (
            <ErrorState
              title="Couldn't load trade ideas"
              message={activeError}
              onRetry={() => (isForYou ? void load('auto', adUnlocks, lens) : void loadAllTrades({ reset: true }))}
              compact
            />
          ) : null}
          {showNotReady && !(hold && notReadyReason === 'trade_deadline_passed') ? (
            notReadyReason === 'trade_deadline_passed' ? (
              <EmptyState icon="time-outline" title="Not ready yet" subtitle={DEADLINE_PASSED_MESSAGE} />
            ) : (
              <NotReadyState
                reason={notReadyReason ?? ''}
                message={tradeHubReasonMessage(notReadyReason ?? '') ?? "Couldn't build Trade Hub ideas for this league."}
                onRetry={() => void load('auto', adUnlocks, lens)}
              />
            )
          ) : null}
        </View>
      }
      renderItem={({ item, index }) => (
        <RowEnter index={index} scope="trade-hub">
          <View style={tradeIdeaInvolvesPlayer(item, highlightPlayerId) ? styles.highlighted : undefined} testID={tradeIdeaInvolvesPlayer(item, highlightPlayerId) ? 'trade-idea-highlighted' : undefined}>
            <TradeListRow
              place={activeData.length === 1 ? 'only' : index === 0 ? 'first' : index === activeData.length - 1 ? 'last' : 'middle'}
              item={tradeIdeaListItem(item, activeKeys[index] ?? String(index), { leagueId, leagueName, navigation, defaultOpen: tradeIdeaInvolvesPlayer(item, highlightPlayerId) })}
            />
          </View>
        </RowEnter>
      )}
      ListEmptyComponent={
        !activeLoading && !activeError && !showNotReady && !heroIdea && !(isForYou && hold && (ideas?.length ?? 0) === 0) ? (
          impactFilterActiveWithNoResults ? (
            <EmptyState
              icon="filter-outline"
              title={`No ${impactFilter ? impactTagConfig(colors)[impactFilter]?.label ?? 'matching' : positionFilter} ideas`}
              subtitle="Clear the filter above to see every trade idea for this strategy."
              actionLabel="Show all"
              onPressAction={() => {
                setImpactFilter(null);
                setPositionFilter(null);
              }}
            />
          ) : (
            <EmptyState
              icon="shuffle-outline"
              actionLabel={isForYou ? 'Build your own in Trade Finder' : undefined}
              onPressAction={isForYou ? () => navigation.navigate('Trades', { leagueId, leagueName, initialTab: 'search' }) : undefined}
              title={isForYou ? EMPTY_COPY.tradeIdeasNone : 'No trades yet'}
              subtitle={
                isForYou
                  ? 'No trade idea clears the bar for this strategy right now. Check back after rosters move.'
                  : 'No trade idea cleared the bar for any team yet. Check back after rosters move.'
              }
            />
          )
        ) : null
      }
      ListFooterComponent={
        <>
          {isForYou ? (
            !activeLoading && !activeError && !notReadyReason && entitlement && entitlement.hidden_count > 0 ? (
              <TradeHubGateCard
                entitlement={entitlement}
                watchingAd={watchingAd}
                onWatchAd={onWatchAd}
                onUpgrade={() => navigation.navigate('Paywall')}
              />
            ) : null
          ) : (
            <AllTradesFooter
              loadingMore={allTradesLoadingMore}
              error={allTradesMoreError}
              hasMore={allTradesHasMore}
              entitlement={allTradesEntitlement}
              onLoadMore={() => void loadAllTrades({ reset: false })}
              onUpgrade={() => navigation.navigate('Paywall')}
            />
          )}
          {isForYou && !isEspnLeagueId(leagueId) ? <MultiTeamIdeasSection leagueId={leagueId} leagueName={leagueName} lens={lens} navigation={navigation} /> : null}
          <ValueSignalsCard leagueId={leagueId} leagueName={leagueName} />
          <ValuesCredit />
        </>
      }
      />
    </View>
  );
}

function AllTradesFooter({
  loadingMore,
  error,
  hasMore,
  entitlement,
  onLoadMore,
  onUpgrade,
}: {
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  entitlement: AllTradesEntitlement | null;
  onLoadMore: () => void;
  onUpgrade: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (loadingMore) {
    return <TradeIdeaSkeletonCard />;
  }
  if (!hasMore) return null;
  const freeGated = Boolean(entitlement && !entitlement.is_premium && entitlement.remaining_free <= 0);
  if (freeGated) {
    return (
      <AnimatedCard style={styles.gateCard}>
        <View style={styles.gateIconDisc}>
          <Ionicons name="lock-closed" size={20} color={colors.premium} />
        </View>
        <AppText style={styles.gateTitle}>More teams to browse</AppText>
        <AppText style={styles.gateBody}>
          Free shows {entitlement?.free_limit} ideas across All Trades. Go Pro to browse every team.
        </AppText>
        <Button label={TRADE_HUB_UPGRADE_LABEL} variant="primary" onPress={onUpgrade} style={styles.gatePrimaryButton} />
      </AnimatedCard>
    );
  }
  return (
    <View>
      {error ? <ErrorState title="Couldn't load more teams" message={error} onRetry={onLoadMore} compact /> : null}
      {error ? null : <Button label="Load More Teams" variant="secondary" onPress={onLoadMore} style={styles.loadMoreButton} />}
    </View>
  );
}

function TradeHubGateCard({
  entitlement,
  watchingAd,
  onWatchAd,
  onUpgrade,
}: {
  entitlement: TradeHubEntitlement;
  watchingAd: boolean;
  onWatchAd: () => void;
  onUpgrade: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const canWatchMoreAds = adsAvailable && entitlement.ad_unlocks_applied < entitlement.max_ad_unlocks;
  return (
    <AnimatedCard style={styles.gateCard}>
      <View style={styles.gateIconDisc}>
        <Ionicons name="lock-closed" size={20} color={colors.premium} />
      </View>
      <AppText style={styles.gateTitle}>{tradeHubGateTitle(entitlement.hidden_count)}</AppText>
      <AppText style={styles.gateBody}>{tradeHubGateBody(entitlement.free_limit, canWatchMoreAds ? entitlement.ad_bonus_per_unlock : null)}</AppText>
      <View style={styles.gateButtonRow}>
        {canWatchMoreAds ? (
          <Button
            label={`Watch ad for +${entitlement.ad_bonus_per_unlock}`}
            variant="secondary"
            onPress={onWatchAd}
            loading={watchingAd}
            style={styles.gatePrimaryButton}
          />
        ) : null}
        <Button label="Upgrade to Pro" variant="primary" onPress={onUpgrade} style={styles.gatePrimaryButton} />
      </View>
    </AnimatedCard>
  );
}

// Legend shown inside Trade Hub's "About this screen" sheet. Definitions
// are sourced from the authoritative server logic, not invented copy:
// high_impact = confidence_label === "High" (trade_hub_engine.py's
// _classify_impact_tag); buy_low = the received asset carries a
// "Backup With Upside"/"Committee Back" opportunity_label
// (_BUY_LOW_OPPORTUNITY_LABELS — "role trending up, price probably hasn't
// caught up yet"); sell_high = the sent asset carries "Starter At Risk"
// (_SELL_HIGH_OPPORTUNITY_LABELS — established trade value from a starter
// reputation, but the opportunity signal underneath is already softening).
// Reuses impactTagConfig's exact labels/colors so the legend, the filter
// chips below, and each card's impact pill never drift from one another.
function impactLegend(colors: ThemeColors): InfoMarkLegendItem[] {
  const config = impactTagConfig(colors);
  return [
    {
      label: config.high_impact.label,
      color: config.high_impact.color,
      description: "The model’s highest-confidence recommendation.",
    },
    {
      label: config.buy_low.label,
      color: config.buy_low.color,
      description: "You’d receive a player whose role is trending up before the market price catches up.",
    },
    {
      label: config.sell_high.label,
      color: config.sell_high.color,
      description: "You’d send a player whose trade value is still strong, but whose role has started to soften.",
    },
  ];
}

/** "12 Trade Ideas / 3 High Impact / 5 Buy Low / 4 Sell High" — a pure
 * client-side tally over the same ideas the list already renders, per the
 * concept sheet's Trade Hub summary row. Every count is real (impact_tag
 * is computed server-side from confidence_label/opportunity_label, not
 * invented here), so an idea with no tag just doesn't count toward any of
 * the three impact buckets — the total is still every idea's real total.
 *
 * Colors here intentionally match `impactTagConfig` below (see that
 * function's comment for the semantic-color fix applied in this pass).
 *
 * Each tile also doubles as a filter chip (this pass): tapping one filters
 * the idea list below to that impact_tag; tapping it again (or tapping
 * "Trade Ideas") clears back to "all." Active/inactive follows the same
 * cyan-emphasis-vs-quiet language as SegmentedTabBar's `segmentActive`
 * (accentMuted fill + accent border) rather than inventing a new chip
 * style — this never changes which ideas exist or how they're ranked,
 * only which of the already-loaded ideas render below. */
/** The website's one filter row (TradeHubFilters): All (N), the impact tags on the board, then the positions. */
function TradeHubFilters({ ideas, filter, onChange }: { ideas: TradeIdea[]; filter: HubFilter; onChange: (next: HubFilter) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const chips = useMemo(() => hubChips(ideas), [ideas]);
  if (chips.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow} contentContainerStyle={styles.chipContent} accessibilityLabel="Filter trade ideas" testID="trade-hub-filters">
      {chips.map((chip) => {
        const active = isChipActive(filter, chip);
        return (
          <PressableScale
            key={chip.key}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => onChange(applyChip(filter, chip))}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={chip.kind === 'position' ? `Position ${chip.label}` : `Filter trade ideas by ${chip.label}`}
          >
            <AppText style={[styles.chipText, active && styles.chipTextActive]}>{chip.label}</AppText>
          </PressableScale>
        );
      })}
    </ScrollView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  updatingNote: { fontSize: FS.bodySm, color: colors.textSecondary, marginBottom: spacing.sm },
  highlighted: { borderWidth: 2, borderColor: colors.accent, borderRadius: radii.lg },
  gateCard: { alignItems: 'center', padding: spacing.lg, marginTop: spacing.xs },
  gateIconDisc: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.premiumMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.sm,
  },
  gateTitle: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  gateBody: {
    fontSize: FS.label,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  gateButtonRow: { flexDirection: 'row', gap: spacing.sm, width: '100%' },
  gatePrimaryButton: { flex: 1 },
  root: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 4 },
  disclaimer: { fontSize: FS.caption, color: colors.textTertiary, marginBottom: spacing.md },
  titleWithInfo: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
  viewModeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.sm },
  loadMoreButton: { alignSelf: 'center', marginTop: spacing.sm, marginBottom: spacing.xl, paddingHorizontal: spacing.xl },
  loading: { marginVertical: spacing.xl },
  skeletonWrap: { marginTop: spacing.sm },
  skeletonCard: { padding: spacing.md },
  skeletonValueBlock: { marginTop: spacing.md },
  notReadyText: { textAlign: 'center', color: colors.textSecondary, lineHeight: 20, marginTop: spacing.xl },
  empty: { textAlign: 'center', color: colors.textSecondary, marginTop: spacing.xl, lineHeight: 20 },
  card: { padding: 0, marginBottom: spacing.md },
  chipRow: { flexGrow: 0, marginBottom: spacing.md },
  chipContent: { gap: spacing.sm, alignItems: 'center' },
  chip: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: colors.glassInput,
  },
  // The shared filter look (components/Chip.tsx): soft pill, no border, the picked one a soft teal fill.
  chipActive: { backgroundColor: colors.accentMuted },
  chipText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
  chipTextActive: { color: colors.accent },
  });
}
