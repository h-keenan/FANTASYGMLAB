import { EMPTY_COPY, WAIVER_PRO_GATE_NOTE } from '../lib/pageCopy';
import NotReadyState from '../components/NotReadyState';
import { waiversReasonMessage } from '../lib/notReadyPages';
import { TERMS } from '../lib/terms';
import { usePlanVersion } from '../lib/planChange';
import type { TabIconName } from '../lib/tabIcons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Linking,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import Button from '../components/Button';
import AppText from '../components/AppText';
import FreshnessLabel from '../components/FreshnessLabel';
import PlayerName from '../components/PlayerName';
import { isEspnLeagueId, leaguePlatformName, leaguePlatformUrl } from '../lib/leaguePlatform';
import GlassCard from '../components/GlassCard';
import Input from '../components/Input';
import { sharedBidNote, sharedDropCandidate } from '../lib/waiverGroups';
import SectionHeading from '../components/SectionHeading';
import SegmentedControl from '../components/SegmentedControl';
import { LargeTitle, SectionTitle } from '../components/TitleKit';
import { WAIVER_COPY, WAIVER_ROW_COPY, WAIVER_TAB_LABELS, waiverPositionChipLabel } from '../lib/waiverHeroView';
import { moreCountLabel, seeAllLabel, topCountLabel, WAIVER_LIST_SHOWN } from '../lib/waiverPickView';
import { Collapse } from '../components/Presence';
import { useFocusEffect, useScrollToTop } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import AnimatedCard from '../components/AnimatedCard';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import { fetchMissingPlayersById } from '../lib/leaguePlayerSearch';
import { SkeletonRows, SkeletonList } from '../components/Skeleton';
import Chip from '../components/Chip';
import FilterDropdownButton from '../components/FilterDropdownButton';
import PageFamilyTabs from '../components/PageFamilyTabs';
import GridBackground from '../components/GridBackground';
import OverallRatingBadge from '../components/OverallRatingBadge';
import PlayerIdentityRow from '../components/PlayerIdentityRow';
import PositionBadge from '../components/PositionBadge';
import PremiumLock from '../components/PremiumLock';
import DashboardStatRow from '../components/DashboardStatRow';
import PlayerAvatar from '../components/PlayerAvatar';
import CompactModule from '../components/CompactModule';
import InfoMark from '../components/InfoMark';
import ViewModeToggle from '../components/ViewModeToggle';
import ValuesCredit from '../components/ValuesCredit';
import { ExploreAllHeader, ExploreAllRow, WaiverBoardSection, exploreBoardRows } from '../components/WaiverBoard';
import type { ExploreRow, ExploreSort, WaiverBoard } from '../lib/waiverBoard';
import WaiverRecommendationCard, {
  waiverInjuryDisplay,
  waiverOpponentContext,
  waiverOpponentContextColor,
  waiverTrendingAddLabel,
} from '../components/WaiverRecommendationCard';
import { api, type DroppablePlayers, type ModelStatus, type NeedsModel, type RosterState, type WaiverPlayer, type WaiverPriorityAdd } from '../lib/api';
import { DROP_RULES_NOTE, DroppablePlayersSection, SharedDropNote, needsBreakdownText } from '../components/SuggestedDrop';
import { waiversHeaderParts, waiversHeaderValue } from '../lib/waiversHeader';
import { rosterRoomChip } from '../lib/computedSurface';
import { limitedDataNote, needsHeadline, teamNeedStat } from '../lib/dropsPresentation';
import { bestAvailableCardVisual } from '../lib/bestAvailableCardVisual';
import { toUserErrorMessage } from '../lib/errorMessages';
import { isIdpPositionFilter, withIdpPositionOptions } from '../lib/idpPresentation';
import { filterByRecommendation, type WaiverRecFilter } from '../lib/waiverChips';
import { listRowIndex, locateWaiverPlayer, WAIVER_HIGHLIGHT_MS } from '../lib/waiverHighlight';
import HighlightFrame from '../components/HighlightFrame';
import { useOrbClearance } from '../lib/orbLayout';
import { positionRankPrestige } from '../lib/positionRankPrestige';
import { rankedPlayerFromWaiverPlayer } from '../lib/playerStubs';
import { waiverPlayerFromRankedPlayer, waiverPoolWithSearch } from '../lib/waiverSearch';
import { useLeaguePlayerSearchState } from '../lib/leaguePlayerSearch';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { usePlayerListViewMode } from '../lib/viewModePreference';
import { useThemeMode } from '../context/ThemeModeContext';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { radii, spacing, TITLE_BLOCK_GAP, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import Money from '../components/Money';
import { swipeLockProps } from '../components/swipeLock';
import { RowEnter } from '../components/Enter';
import { formatMoney } from '../lib/money';
import TextWithArrow from '../components/TextWithArrow';
import { reportFooterScroll } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'Waivers'>;

// K joins the filter chips alongside the four skill positions — the waiver
// pool already ranks kickers (see BEST_AVAILABLE_POSITIONS and the backend's
// own ["QB","RB","WR","TE","K"] enumeration in modules/waivers_ui.py), it was
// just missing from this chip row. DEF/DST is deliberately left out: the
// waiver pipeline doesn't surface team defenses at all, so a "DEF" chip
// would always render an empty list.
const POSITIONS = ['ALL', 'QB', 'RB', 'WR', 'TE', 'K'];
const BEST_AVAILABLE_POSITIONS = ['QB', 'RB', 'WR', 'TE', 'K'];

type WaiverTab = 'recommended' | 'explore' | 'watchlist';
const TAB_OPTIONS: Array<{ key: WaiverTab; label: string; glyph: TabIconName }> = [
  { key: 'recommended', label: WAIVER_TAB_LABELS.recommended, glyph: 'recommended' },
  { key: 'explore', label: 'Explore', glyph: 'explore' },
  { key: 'watchlist', label: 'Watchlist', glyph: 'watchlist' },
];
const REC_FILTER_OPTIONS: Array<{ key: WaiverRecFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'Add', label: 'Add' },
  { key: 'Stash', label: 'Stash' },
  { key: 'Watch', label: 'Watch' },
];


/** Section header used across every board on this screen — a plain
 * uppercase kicker plus an optional one-line caption underneath, replacing
 * a mix of ad hoc labels so "Priority Adds," "Best Available by Position,"
 * and "All Free Agents" all read as one family of section boundary. */
/** A board fetched this recently is not fetched again when the Waivers tab regains focus. */
const WAIVERS_FOCUS_FRESH_MS = 30 * 1000;

export default function WaiversScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const copy = useExperienceCopy();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagueId, leagueName, playerId: deepLinkPlayerId } = route.params;
  const listRef = useRef<FlatList<WaiverPlayer | ExploreRow>>(null);
  // Tapping the open Waivers tab in the footer scrolls the list to the top (after popping the tab's stack to this page).
  useScrollToTop(listRef);
  const listWrapRef = useRef<View>(null);
  const scrollY = useRef(0);
  const handledDeepLink = useRef<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [openRowId, setOpenRowId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [deepLinkMissing, setDeepLinkMissing] = useState(false);
  const { lens, lensReady } = useValuationLens(leagueId);
  const [staleAsOf, setStaleAsOf] = useState<string | null>(null);
  const [freeAgents, setFreeAgents] = useState<WaiverPlayer[] | null>(null);
  // IDP leagues only; empty otherwise.
  const [idpAgents, setIdpAgents] = useState<WaiverPlayer[]>([]);
  const [defenseSlotOpen, setDefenseSlotOpen] = useState(false);
  const [priorityAdds, setPriorityAdds] = useState<WaiverPriorityAdd[]>([]);
  const [neededPositions, setNeededPositions] = useState<string[]>([]);
  const [needsModel, setNeedsModel] = useState<NeedsModel | null>(null);
  const [droppable, setDroppable] = useState<DroppablePlayers | null>(null);
  const [rosterState, setRosterState] = useState<RosterState | null>(null);
  const [modelStatus, setModelStatus] = useState<ModelStatus | null>(null);
  const [stashCandidates, setStashCandidates] = useState<WaiverPlayer[]>([]);
  const [watchlistCandidates, setWatchlistCandidates] = useState<WaiverPlayer[]>([]);
  const [faabTargets, setFaabTargets] = useState<WaiverPlayer[]>([]);
  const [isPremium, setIsPremium] = useState(true);
  const [usageGated, setUsageGated] = useState(false);
  const [stats, setStats] = useState<{ available: number | null; faab: string; faabAmount?: number | null; faabLabel: string }>({
    available: null,
    faab: '—',
    faabLabel: 'FAAB',
  });
  const [tab, setTab] = useState<WaiverTab>(route.params.tab ?? 'recommended');
  // Picked from the GM orb while Waivers is already open.
  const requestedTab = route.params.tab;
  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);
  const [recFilter, setRecFilter] = useState<WaiverRecFilter>('all');
  const [waiverBoard, setWaiverBoard] = useState<WaiverBoard | null>(null);
  const [exploreSort, setExploreSort] = useState<ExploreSort>('delta');
  const [targetIds, setTargetIds] = useState<string[] | null>(null);
  const [targetsFailed, setTargetsFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeReason, setNoticeReason] = useState<string | null>(null);
  const [position, setPosition] = useState('ALL');
  const [search, setSearch] = useState('');
  const { viewMode, setViewMode } = usePlayerListViewMode('waivers');

  useScreenHeaderTitle(navigation, 'Waivers', leagueName);
  // A purchase made anywhere reloads the board (it skips the freshness window), so the Pro lock and usage gate clear at once.
  const planVersion = usePlanVersion();

  // The board loaded for (league, lens, reload) at this time. Waivers stays mounted in its tab, so coming back to it within
  // the freshness window keeps what is on screen instead of fetching and re-rendering the whole board again.
  const loadedAt = useRef<{ key: string; at: number } | null>(null);
  useFocusEffect(
    useCallback(() => {
      // No read until the league's lens is known (web: lensReady), so a redraft league never paints Dynasty numbers first.
      if (!lensReady) return undefined;
      let cancelled = false;
      const loadKey = `${leagueId}|${lens}|${reloadToken}|${planVersion}`;
      if (loadedAt.current && loadedAt.current.key === loadKey && Date.now() - loadedAt.current.at < WAIVERS_FOCUS_FRESH_MS) return undefined;
      (async () => {
        try {
          setError(null);
          const result = await api.getLeagueWaivers(leagueId, { lens, limit: 300 });
          if (cancelled) return;
          setStaleAsOf(result.sleeper_data_as_of ?? null);
          setFreeAgents(result.players);
          setIdpAgents(result.idp_players ?? []);
          setDefenseSlotOpen(result.team_defense?.empty_slot === true);
          setPriorityAdds(result.priority_adds);
          setWaiverBoard(result.waiver_board ?? null);
          setNeededPositions(result.needed_positions);
          setNeedsModel(result.needs_model ?? null);
          setDroppable(result.droppable_players ?? null);
          setRosterState(result.roster_state ?? null);
          setModelStatus(result.model_status ?? null);
          setStashCandidates(result.stash_candidates);
          setWatchlistCandidates(result.watchlist_candidates);
          setFaabTargets(result.faab_targets);
          setIsPremium(result.entitlement.is_premium);
          setUsageGated(Boolean(result.usage_gate));
          setStats({
            available: result.available_count ?? result.players.length,
            ...(result.faab_enabled === false
              ? { faab: result.waiver_mode === 'reverse_standings' ? 'Reverse' : 'Rolling', faabLabel: 'Waivers' }
              : { faab: result.faab_remaining != null ? formatMoney(result.faab_remaining) : '—', faabAmount: result.faab_remaining ?? null, faabLabel: 'FAAB' }),
          });
          setNotice(result.reason ? waiversReasonMessage(result.reason) : null);
          setNoticeReason(result.reason || null);
          loadedAt.current = { key: loadKey, at: Date.now() };
        } catch (err) {
          if (!cancelled) setError(toUserErrorMessage(err, 'Failed to load waivers.'));
        } finally {
          setPullRefreshing(false);
          if (!cancelled) setLoading(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [leagueId, lens, lensReady, reloadToken, planVersion]),
  );

  // The loaded wire is the top 300 free agents; a typed search also asks the
  // server (free agents only) so a deeper free agent is still findable. IDP
  // free agents are already loaded in full, so they need no server search.
  const idpTab = isIdpPositionFilter(position);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const searchState = useLeaguePlayerSearchState(idpTab ? '' : leagueId, lens, search, { availableOnly: true, attempt: searchAttempt });
  const searchMatches = searchState.players;
  const ownRosterIds = useMemo(() => new Set((droppable?.players ?? []).map((p) => p.player_id)), [droppable]);
  const filtered = useMemo(() => {
    if (!freeAgents) return [];
    const query = search.trim().toLowerCase();
    let pool = idpTab ? idpAgents : freeAgents;
    if (!idpTab) pool = waiverPoolWithSearch(pool, searchMatches, ownRosterIds);
    return pool
      .filter((p) => position === 'ALL' || p.position === position)
      .filter((p) => !query || (p.name ?? '').toLowerCase().includes(query));
  }, [freeAgents, idpAgents, idpTab, position, search, searchMatches, ownRosterIds]);
  const positionOptions = useMemo(() => withIdpPositionOptions(POSITIONS, idpAgents), [idpAgents]);
  // Mirrors modules/waivers_ui.py's render_free_agent_summary_cards: prefer
  // non-stale players with a real score as the pool, falling back to the
  // full free-agent list only if nothing qualifies league-wide (not a
  // per-position fallback) — then the single top scorer per position, plus
  // how many active options exist at that position.
  const bestAvailable = useMemo(() => {
    if (!freeAgents || freeAgents.length === 0) return [];
    const recommendable = freeAgents.filter((p) => p.recommendable !== false);
    const activeAgents = recommendable.filter((p) => !p.stale_free_agent && (p.score ?? 0) > 0);
    const source = activeAgents.length > 0 ? activeAgents : recommendable;
    return BEST_AVAILABLE_POSITIONS.map((pos) => {
      const group = source.filter((p) => p.position === pos);
      if (group.length === 0) return null;
      const top = [...group].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
      return { position: pos, player: top, count: group.length };
    }).filter((entry): entry is { position: string; player: WaiverPlayer; count: number } => entry !== null);
  }, [freeAgents]);

  // Watchlist = the user's Watchlist that are currently free agents here. Read each time the tab opens and each time this page is
  // focused again (a player added or removed on another page shows up); what is on screen stays until the new answer lands.
  useFocusEffect(
    useCallback(() => {
      if (tab !== 'watchlist') return undefined;
      let cancelled = false;
      api
        .getGmTargets(leagueId)
        .then((result) => {
          if (cancelled) return;
          setTargetIds(result.targets.map((t) => t.player_id));
          setTargetsFailed(false);
        })
        .catch(() => {
          // A failed refresh keeps the list already shown; only a first load with nothing yet shows the failure.
          if (!cancelled) setTargetsFailed((prev) => prev || targetIdsRef.current === null);
        });
      return () => {
        cancelled = true;
      };
    }, [tab, leagueId]),
  );
  const targetIdsRef = useRef<string[] | null>(null);
  targetIdsRef.current = targetIds;

  // A watched player who is a free agent but ranks below the loaded top 300 is resolved by id and checked against every roster in
  // the league (free agent = on no roster), so the Watchlist never claims "none are free agents" for someone who is.
  const [deepWatch, setDeepWatch] = useState<WaiverPlayer[]>([]);
  const missingWatchKey = useMemo(() => {
    if (!freeAgents || !targetIds) return '';
    const have = new Set([...freeAgents, ...idpAgents].map((p) => p.player_id));
    return targetIds.filter((id) => !have.has(id)).sort().join(',');
  }, [freeAgents, idpAgents, targetIds]);
  useEffect(() => {
    if (!missingWatchKey || !lensReady) {
      setDeepWatch([]);
      return undefined;
    }
    let cancelled = false;
    const ids = missingWatchKey.split(',');
    Promise.all([fetchMissingPlayersById(leagueId, lens, ids, []), api.getLeagueRosters(leagueId)])
      .then(([found, rosters]) => {
        if (cancelled) return;
        const rostered = new Set<string>();
        for (const roster of rosters.rosters) for (const id of Array.isArray(roster.players) ? roster.players : []) rostered.add(String(id));
        setDeepWatch(found.filter((p) => !rostered.has(p.player_id)).map(waiverPlayerFromRankedPlayer));
      })
      .catch(() => {
        if (!cancelled) setDeepWatch([]);
      });
    return () => {
      cancelled = true;
    };
  }, [missingWatchKey, leagueId, lens, lensReady]);
  const watchlistPlayers = useMemo(() => {
    if (!freeAgents || !targetIds) return [];
    const ids = new Set(targetIds);
    return [...freeAgents.filter((p) => ids.has(p.player_id)), ...deepWatch.filter((p) => ids.has(p.player_id))];
  }, [freeAgents, targetIds, deepWatch]);

  // `playerId` route param (web: ?playerId=): pick the tab that holds the
  // player, highlight their card briefly, scroll to it. Runs once per id, after
  // the first successful load; a player not on the list shows a short notice.
  useEffect(() => {
    const id = (deepLinkPlayerId ?? '').trim();
    if (!id || !freeAgents || handledDeepLink.current === id) return;
    handledDeepLink.current = id;
    const target = locateWaiverPlayer(id, {
      priorityAdds,
      stashCandidates,
      watchlistCandidates,
      faabTargets,
      players: freeAgents,
      idpPlayers: idpAgents,
      isPremium,
    });
    if (!target.found) {
      setDeepLinkMissing(true);
      return;
    }
    setDeepLinkMissing(false);
    setTab(target.tab);
    setSearch('');
    setPosition(target.position);
    setHighlightId(id);
  }, [deepLinkPlayerId, freeAgents, idpAgents, priorityAdds, stashCandidates, watchlistCandidates, faabTargets, isPremium]);

  useEffect(() => {
    if (!highlightId) return;
    const clear = setTimeout(() => setHighlightId(null), WAIVER_HIGHLIGHT_MS);
    return () => clearTimeout(clear);
  }, [highlightId]);

  // Explore rows are virtualized, so scroll by index once the filtered list
  // reflects the deep link. Recommended cards scroll via HighlightFrame.
  useEffect(() => {
    if (!highlightId || tab !== 'explore') return;
    const index = filtered.findIndex((p) => p.player_id === highlightId);
    if (index < 0) return;
    const t = setTimeout(() => {
      listRef.current?.scrollToIndex({
        index: listRowIndex(index, viewMode === 'grid' ? 2 : 1),
        viewPosition: 0.3,
        animated: true,
      });
    }, 250);
    return () => clearTimeout(t);
  }, [highlightId, tab, filtered, viewMode]);

  const revealFrame = useCallback((windowY: number) => {
    listWrapRef.current?.measureInWindow((_x, wrapY) => {
      listRef.current?.scrollToOffset({
        offset: Math.max(0, scrollY.current + windowY - wrapY - 120),
        animated: true,
      });
    });
  }, []);

  const openPlayer = useCallback(
    (player: WaiverPlayer) =>
      openQuickView(rankedPlayerFromWaiverPlayer(player), { leagueId, leagueName }),
    [openQuickView, leagueId, leagueName],
  );

  const exploreSorted = useMemo(
    () => (waiverBoard ? exploreBoardRows(filtered, waiverBoard, exploreSort) : []),
    [filtered, waiverBoard, exploreSort],
  );
  const lastFilteredIndex = filtered.length - 1;
  const renderFreeAgentItem = useCallback(
    ({ item, index }: { item: WaiverPlayer | ExploreRow; index: number }) =>
      'player' in item ? (
        <ExploreAllRow row={item} onOpen={openPlayer} first={index === 0} last={index === exploreSorted.length - 1} />
      ) : (
      (() => {
        const row = (
          <FreeAgentListItem
            player={item}
            index={index}
            isLast={index === lastFilteredIndex}
            grid={viewMode === 'grid'}
            highlighted={item.player_id === highlightId}
            onOpenPlayer={openPlayer}
          />
        );
        // The screen entrance staggers the first 6 rows (list view only; the grid keeps its own layout).
        return viewMode === 'grid' ? row : <RowEnter index={index} scope="waivers">{row}</RowEnter>;
      })()
    ),
    [lastFilteredIndex, viewMode, highlightId, openPlayer, waiverBoard, exploreSorted.length],
  );

  // The board's Best add is the screen's one hero; without a board the top Priority Add is. The rest are the list.
  const boardHeroId = waiverBoard?.best_move?.player_id ?? null;
  const topPriority = boardHeroId ? null : (priorityAdds[0] ?? null);
  const secondaryPriority = priorityAdds.filter((p) => p.player_id !== topPriority?.player_id && p.player_id !== boardHeroId);
  const visibleSecondary = filterByRecommendation(secondaryPriority, recFilter);
  const sharedDrop = sharedDropCandidate(visibleSecondary);
  const bidNote = sharedBidNote(visibleSecondary);
  const priorityCaption =
    neededPositions.length > 0
      ? `Personalized for your needs at ${neededPositions.join(', ')}`
      : 'Personalized for your roster';

  const renderSecondary = (rows: WaiverPriorityAdd[], offset: number, lastIsEnd: boolean) =>
    rows.map((player, i) => {
      const index = offset + i;
      return (
        <HighlightFrame key={player.player_id} active={player.player_id === highlightId} onReveal={revealFrame}>
          <WaiverRecommendationCard
            player={player}
            variant="compact"
            addNowUrl={leaguePlatformUrl(leagueId)}
            rank={index + (topPriority ? 2 : 1)}
            showDivider={!(lastIsEnd && i === rows.length - 1)}
            onPress={() => openPlayer(player)}
            open={openRowId === player.player_id}
            onToggle={() => setOpenRowId((id) => (id === player.player_id ? null : player.player_id))}
            sharedDropId={sharedDrop?.playerId ?? null}
          />
        </HighlightFrame>
      );
    });

  // Everything above the list scrolls WITH it (header module, notices, tab row, view and filter controls): it is the list's own
  // header, so the page is one scroll and nothing is a fixed strip eating the screen. Web twin: the page scrolls as one.
  const showBody = !loading && !(error && !freeAgents);
  const pageHead = (
    <View style={styles.pageHead}>
      {/* ONE compact header module (summary: available, FAAB, team need). The explainer, the ranking note, the stat
          tiles, the beginner intro, the needs sentence + position badges and the Sleeper link all sit in its body, one
          tap away; the Sleeper link is also the module's action. Nothing was removed (coridian_: "look how much space is
          wasted"). Web twin: WaiversContent's waivers-header module. */}
      <View style={styles.headerModule}>
        <LargeTitle style={styles.largeTitleGap}>{WAIVER_COPY.title}</LargeTitle>
        <CompactModule
          id="waivers.header"
          testID="waivers-header-module"
          title={WAIVER_COPY.headerModuleTitle}
          info={
            <InfoMark
              label={WAIVER_COPY.headerModuleTitle}
              lines={[needsModel ? needsBreakdownText(needsModel) : null, copy.help('waiversIntro')]}
            />
          }
          icon="addDrop"
          tone="accent"
          value={waiversHeaderValue(teamNeedStat({ needs_model: needsModel, needed_positions: neededPositions }))?.text}
          valueTone={waiversHeaderValue(teamNeedStat({ needs_model: needsModel, needed_positions: neededPositions }))?.tone}
          parts={waiversHeaderParts({
            available: stats.available,
            faabLabel: stats.faabLabel,
            faab: stats.faab,
            need: teamNeedStat({ needs_model: needsModel, needed_positions: neededPositions }),
            room: rosterRoomChip(rosterState),
          })}
        >
          <View style={styles.headerBody}>
            {/* In the body, not the header row: beside the need chip it squeezed the title to "Free...". The main card has its own Add now link. */}
            {leaguePlatformUrl(leagueId) ? (
              <PressableScale
                onPress={() => void Linking.openURL(leaguePlatformUrl(leagueId) as string)}
                accessibilityRole="link"
                accessibilityLabel={`Open your league in ${leaguePlatformName(leagueId)} to place a claim`}
                hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
              >
                <TextWithArrow style={styles.sleeperLink} icon="arrow-up-right">{leaguePlatformName(leagueId)}</TextWithArrow>
              </PressableScale>
            ) : null}
            <AppText style={styles.headerSubtitle}>
              {`Free agents ranked for your roster, ordered by fit for ${
                neededPositions.length > 0 ? `your needs at ${neededPositions.join(', ')}` : 'your team'
              }, not just raw value. Tap any recommendation for the full breakdown. That's where you decide. FantasyDesk doesn't submit waiver claims for you; place the claim from your ${leaguePlatformName(leagueId)} league once you've decided.`}
            </AppText>
            <DashboardStatRow
              topic="waivers"
              items={[
                { label: 'Available', value: stats.available != null ? String(stats.available) : '—' },
                { label: stats.faabLabel, value: stats.faab, amount: stats.faabAmount },
                { label: 'Team need', value: teamNeedStat({ needs_model: needsModel, needed_positions: neededPositions }) },
              ]}
            />
            <AppText style={styles.needsHeadline} testID="needs-headline">
              {needsHeadline({ needs_model: needsModel, needed_positions: neededPositions })}
            </AppText>
            {neededPositions.length > 0 ? (
              <View style={styles.needsRow}>
                {neededPositions.map((pos) => (
                  <PositionBadge key={pos} position={pos} />
                ))}
              </View>
            ) : null}
            {limitedDataNote(modelStatus) ? (
              <AppText style={styles.limitedNote} testID="limited-data-note">
                {limitedDataNote(modelStatus)}
              </AppText>
            ) : null}
          </View>
        </CompactModule>
      </View>

      {deepLinkMissing ? (
        <AppText style={styles.notice}>That player isn&apos;t on your waiver list right now.</AppText>
      ) : null}
      {notice ? <NotReadyState reason={noticeReason ?? ''} message={notice} onRetry={() => setReloadToken((n) => n + 1)} /> : null}
      {defenseSlotOpen ? (
        <AppText style={styles.notice}>{`Your D/ST slot is open. Team defenses are not ranked here, so check ${leaguePlatformName(leagueId)}'s free agents for one.`}</AppText>
      ) : null}

      {/* ONE tab row (the Team family strip) and ONE compact control row: the view selector plus the filters
          that belong to that view (web twin: the waiver-controls row). */}
      <PageFamilyTabs family="team" active="waivers" leagueId={leagueId} leagueName={leagueName} />
      {staleAsOf ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={staleAsOf} /> : null}
      <View style={styles.controlRow} testID="waiver-controls">
        <View style={styles.viewSelectFull}>
          <SegmentedControl<WaiverTab>
            options={TAB_OPTIONS.map((o) => ({ key: o.key, label: o.label }))}
            active={tab}
            onChange={(next) => {
              setTab(next);
              listRef.current?.scrollToOffset({ offset: 0, animated: false });
            }}
            testID="waivers-view-select"
          />
        </View>
        {tab === 'explore' ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.positionChips} accessibilityLabel={WAIVER_ROW_COPY.positionFilter} testID="waiver-position-chips" {...swipeLockProps}>
              {positionOptions.map((pos) => (
                <Chip key={pos} label={waiverPositionChipLabel(pos)} selected={position === pos} onPress={() => setPosition(pos)} testID="waiver-position-chip" />
              ))}
            </ScrollView>
            <ViewModeToggle value={viewMode} onChange={setViewMode} />
          </>
        ) : null}
      </View>
    </View>
  );

  return (
    <View style={[styles.container, { paddingTop: headerHeight }]}>
      <GridBackground />
      {/* The list is always mounted: while loading, or when the first read failed, its header is the page head plus the skeleton or the error. */}
        <View ref={listWrapRef} collapsable={false} style={styles.listWrap}>
        <FlatList
          ref={listRef}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={pullRefreshing}
              onRefresh={() => {
                setPullRefreshing(true);
                setReloadToken((n) => n + 1);
              }}
            />
          }
          onScroll={(e: NativeSyntheticEvent<NativeScrollEvent>) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
            reportFooterScroll(e);
          }}
          scrollEventThrottle={16}
          onScrollToIndexFailed={(info) => {
            listRef.current?.scrollToOffset({
              offset: info.averageItemLength * info.index,
              animated: true,
            });
            setTimeout(() => {
              listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0.3, animated: true });
            }, 300);
          }}
          ListFooterComponent={showBody ? <ValuesCredit freshness={['values', 'injuries']} /> : null}
          initialNumToRender={5}
          maxToRenderPerBatch={4}
          windowSize={7}
          key={`cols-${tab === 'explore' && viewMode === 'grid' && !waiverBoard ? 2 : 1}`}
          data={!showBody ? [] : tab === 'explore' ? (waiverBoard ? exploreSorted : filtered) : tab === 'watchlist' ? watchlistPlayers : []}
          keyExtractor={(item) => ('player' in item ? item.player.player_id : item.player_id)}
          numColumns={tab === 'explore' && viewMode === 'grid' && !waiverBoard ? 2 : 1}
          columnWrapperStyle={tab === 'explore' && viewMode === 'grid' && !waiverBoard ? styles.gridRow : undefined}
          ListHeaderComponent={
            <>
            {pageHead}
            {error && freeAgents && !loading ? <RefreshFailedStrip onRetry={() => setReloadToken((n) => n + 1)} /> : null}
            {loading ? (
              <SkeletonRows count={6} style={styles.loading} />
            ) : error && !freeAgents ? (
              <ErrorState
                title="Couldn't load waivers"
                message={error}
                onRetry={() => {
                  setLoading(true);
                  setReloadToken((n) => n + 1);
                }}
              />
            ) : tab === 'recommended' ? (
              <View>
                {waiverBoard ? <WaiverBoardSection board={waiverBoard} onOpen={openPlayer} /> : null}
                {boardHeroId && !topPriority ? null : topPriority ? (
                  <View style={styles.sectionBlock}>
                    <AppText style={styles.secondaryCaption}>{priorityCaption}</AppText>
                    <HighlightFrame active={topPriority.player_id === highlightId} onReveal={revealFrame}>
                      <WaiverRecommendationCard
                        player={topPriority}
                        variant="primary"
                        addNowUrl={leaguePlatformUrl(leagueId)}
                        onPress={() => openPlayer(topPriority)}
                      />
                    </HighlightFrame>
                  </View>
                ) : (
                  <AppText style={styles.secondaryCaption}>
                    {waiverBoard && waiverBoard.total > 0
                      ? 'No Priority Add is a need right now. The board above has the moves that still help.'
                      : EMPTY_COPY.waiversNone}
                  </AppText>
                )}
                {secondaryPriority.length > 0 ? (
                  <View style={styles.sectionBlock}>
                    <SectionTitle
                      icon="moves"
                      topic="waivers"
                      right={
                        <View style={styles.listFilterRight}>
                          {topCountLabel(visibleSecondary.length) ? <AppText style={styles.moreCount}>{moreOpen ? `all ${visibleSecondary.length}` : topCountLabel(visibleSecondary.length)}</AppText> : null}
                          <FilterDropdownButton<string>
                            label="Recommendation filter"
                            select
                            options={REC_FILTER_OPTIONS.map((o) => (o.key === 'all' ? 'All adds' : o.label))}
                            value={recFilter === 'all' ? 'All adds' : recFilter}
                            onChange={(label) => setRecFilter(label === 'All adds' ? 'all' : (label as WaiverRecFilter))}
                            testID="waivers-rec-filter"
                          />
                        </View>
                      }
                    >{WAIVER_COPY.moreOnTheWire}</SectionTitle>
                    {visibleSecondary.length === 0 ? (
                      <AppText style={styles.secondaryCaption}>None in this group.</AppText>
                    ) : (
                      <AnimatedCard style={styles.compactGroupCard}>
                        {sharedDrop ? <SharedDropNote drop={sharedDrop.first.drop_suggestion!.drop!} count={sharedDrop.count} /> : null}
                        {bidNote ? (
                          <Money style={styles.secondaryCaption} testID="waiver-bid-note">
                            {`Bid ranges are ${bidNote}. Tap a row for its value, why and roster move.`}
                          </Money>
                        ) : null}
                        {renderSecondary(visibleSecondary.slice(0, WAIVER_LIST_SHOWN), 0, visibleSecondary.length <= WAIVER_LIST_SHOWN)}
                        {visibleSecondary.length > WAIVER_LIST_SHOWN ? (
                          <>
                            <Collapse open={moreOpen}>{renderSecondary(visibleSecondary.slice(WAIVER_LIST_SHOWN), WAIVER_LIST_SHOWN, true)}</Collapse>
                            <Button
                              label={moreOpen ? (seeAllLabel('adds on the wire', visibleSecondary.length, WAIVER_LIST_SHOWN, true) ?? '') : `${seeAllLabel('adds on the wire', visibleSecondary.length, WAIVER_LIST_SHOWN, false) ?? ''}  ${moreCountLabel(visibleSecondary.length)}`}
                              variant="ghost"
                              expanded={moreOpen}
                              accessibilityLabel={seeAllLabel('adds on the wire', visibleSecondary.length, WAIVER_LIST_SHOWN, moreOpen) ?? undefined}
                              testID="more-adds-expand"
                              onPress={() => setMoreOpen((o) => !o)}
                            />
                          </>
                        ) : null}
                      </AnimatedCard>
                    )}
                  </View>
                ) : null}
                {droppable ? (
                  <View style={styles.sectionBlock}>
                    <SectionTitle icon="roster" topic="waivers" right={<InfoMark label="drop suggestions" lines={[DROP_RULES_NOTE]} />}>Players you could drop</SectionTitle>
                    <DroppablePlayersSection data={droppable} />
                  </View>
                ) : null}
                {bestAvailable.length > 0 ? (
                  <View style={styles.sectionBlock}>
                    <SectionTitle icon="stats" topic="waivers">{WAIVER_COPY.positionSnapshot}</SectionTitle>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bestAvailableRow} {...swipeLockProps}>
                      {bestAvailable.map(({ position: pos, player, count }) => (
                        <BestAvailableCard
                          key={pos}
                          position={pos}
                          player={player}
                          note={`${count} active`}
                          onPress={() => openPlayer(player)}
                        />
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
                <SecondaryWaiverBoard
                  isPremium={isPremium}
                  usageGated={usageGated}
                  stashCandidates={stashCandidates}
                  watchlistCandidates={watchlistCandidates}
                  faabTargets={faabTargets}
                  onPressPlayer={openPlayer}
                  highlightId={highlightId}
                  onReveal={revealFrame}
                />
              </View>
            ) : tab === 'explore' ? (
              <View>
                <GlassCard style={styles.discoveryCard}>
                  <Input
                    placeholder="Search free agents"
                    value={search}
                    onChangeText={setSearch}
                    autoCapitalize="none"
                  />
                </GlassCard>
                {searchState.failed ? (
                  <RefreshFailedStrip text="Couldn't search every free agent." onRetry={() => setSearchAttempt((n) => n + 1)} testID="waiver-search-failed" />
                ) : null}
                {waiverBoard ? (
                  <ExploreAllHeader board={waiverBoard} count={filtered.length} sort={exploreSort} onSort={setExploreSort} />
                ) : (
                  <SectionTitle icon="players" topic="waivers">{WAIVER_COPY.allFreeAgents}</SectionTitle>
                )}
              </View>
            ) : (
              <View>
                <SectionTitle icon="watchlist" topic="waivers">{WAIVER_COPY.watchlist}</SectionTitle>
                {targetsFailed ? <AppText style={styles.secondaryCaption}>Couldn't load your Watchlist.</AppText> : null}
                {!targetsFailed && targetIds === null ? <SkeletonList label={TERMS.watchlist} count={3} /> : null}
              </View>
            )}
            </>
          }
          contentContainerStyle={[styles.listContent, { paddingBottom: orbClearance }]}
          renderItem={renderFreeAgentItem}
          ListEmptyComponent={
            !showBody ? null : tab === 'explore' && searchState.pending ? (
              <SkeletonList label="matching free agents" count={3} />
            ) : tab === 'explore' && searchState.failed ? null : tab === 'explore' ? (
              <EmptyState
                icon="search-outline"
                title="No free agents match"
                subtitle="Try a different search term or position filter."
                actionLabel="Clear filters"
                onPressAction={() => {
                  setSearch('');
                  setPosition('ALL');
                }}
              />
            ) : tab === 'watchlist' && targetIds !== null && !targetsFailed ? (
              <EmptyState
                icon="bookmark-outline"
                title="No Watchlist players on the wire"
                subtitle="None of your Watchlist players are free agents right now."
              />
            ) : null
          }
        />
        </View>
    </View>
  );
}

// PlayerDetail's route param still expects the /rankings RankedPlayer shape
// (canonical_* ranks); waivers intentionally computes wire-relative ranks
// instead (see api.ts's WaiverPlayer doc comment), so
// rankedPlayerFromWaiverPlayer (lib/playerStubs.ts, shared with League
// Overview's compact Waiver Suggestions section) only forwards the fields
// Quick View actually reads rather than pretending the rank fields mean the
// same thing.

function SecondaryWaiverBoard({
  isPremium,
  usageGated,
  stashCandidates,
  watchlistCandidates,
  faabTargets,
  onPressPlayer,
  highlightId,
  onReveal,
}: {
  highlightId: string | null;
  onReveal: (windowY: number) => void;
  isPremium: boolean;
  usageGated: boolean;
  stashCandidates: WaiverPlayer[];
  watchlistCandidates: WaiverPlayer[];
  faabTargets: WaiverPlayer[];
  onPressPlayer: (player: WaiverPlayer) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!isPremium) {
    return (
      <View style={styles.secondaryLockWrap}>
        <PremiumLock
          title="Full waiver board and FAAB shortlist"
          description={WAIVER_PRO_GATE_NOTE + (usageGated ? ' Pro also adds usage trends and role flags to each pickup.' : '')}
        />
      </View>
    );
  }
  if (stashCandidates.length === 0 && watchlistCandidates.length === 0 && faabTargets.length === 0) {
    return null;
  }
  const groups: Array<{ label: string; players: WaiverPlayer[] }> = [
    { label: 'Top Stash Candidates', players: stashCandidates },
    { label: TERMS.depthAdds, players: watchlistCandidates },
    { label: 'FAAB Shortlist', players: faabTargets },
  ].filter((group) => group.players.length > 0);
  return (
    <View style={styles.secondaryBoard}>
      {groups.map((group, groupIndex) => (
        <View key={group.label} style={styles.sectionBlock}>
          <SectionHeading
            title={group.label}
            info={
              groupIndex === 0 ? (
                <InfoMark
                  label="the stash, depth and FAAB lists"
                  lines={[
                    "Ranked by raw value. Includes positions you don't currently need, so a higher number here can still rank below a lower one in Priority Adds above. Kickers and defenses are never stash candidates.",
                  ]}
                />
              ) : undefined
            }
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.bestAvailableRow} {...swipeLockProps}>
            {group.players.map((player) => (
              <HighlightFrame key={player.player_id} active={player.player_id === highlightId} onReveal={onReveal}>
                <BestAvailableCard
                  position={player.position ?? ''}
                  player={player}
                  note={player.team ?? undefined}
                  onPress={() => onPressPlayer(player)}
                />
              </HighlightFrame>
            ))}
          </ScrollView>
        </View>
      ))}
    </View>
  );
}

/**
 * coridian_ (Discord, this pass): "we can have the border be the prestige
 * color with a glowing effect, have the name of the prestige along the top,
 * have the overall top right and name bottom center middle. And whatever
 * else." The prestige tier is the same league-wide top-5-at-position
 * gold/silver/bronze banding `OverallRatingBadge`'s crown already uses (see
 * lib/positionRankPrestige.ts) — not a new color system — and the glow
 * treatment is `AnimatedCard`'s own existing `glow`/`glowColor` props (the
 * same mechanism Dashboard's Top Priority card uses), not a bespoke shadow.
 * Only a tiered player gets the colored glow border + label; an untiered
 * player (outside the top 5 at their position) keeps AnimatedCard's normal
 * plain hairline border and shows no label row at all — per
 * UI_MAGNA_CARTA.md §14/§15, the glow/colored-border treatment stays
 * meaningful by not applying to every card uniformly.
 *
 * Per UI_HIERARCHY_DIRECTIVE.md §11 (player identity must outrank badges),
 * the player's name — even though it now sits bottom-center rather than
 * up top — stays the single largest/boldest text on the card
 * (`bestAvailableName`, 15/800) specifically to outweigh the smaller
 * prestige label (10/800, uppercase kicker) and the OVR badge's own tiny
 * text, rather than letting top-of-card placement read as "most important."
 *
 * Feature parity vs. the previous layout: PositionBadge, headshot, numeric
 * score, and the "{count} active" context all still render — only their
 * position within the card changed to make room for the prestige label row
 * and the bottom-center name.
 */
function BestAvailableCard({
  position,
  player,
  note,
  onPress,
}: {
  position: string;
  player: WaiverPlayer;
  note?: string;
  onPress: () => void;
}) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const prestige = positionRankPrestige(player.position_rank, isDark);
  const visual = bestAvailableCardVisual(prestige.tier, player.position, player.position_rank);
  return (
    <AnimatedCard
      style={styles.bestAvailableCard}
      onPress={onPress}
      glow={visual.glow}
      glowColor={prestige.color ?? undefined}
    >
      <View style={styles.bestAvailableTopRow}>
        {visual.prestigeLabel ? (
          <AppText style={[styles.bestAvailablePrestigeLabel, { color: prestige.color ?? colors.textTertiary }]} numberOfLines={1}>
            {visual.prestigeLabel}
          </AppText>
        ) : (
          <View />
        )}
        <OverallRatingBadge rating={player.overall_rating} positionRank={player.position_rank} />
      </View>
      <PlayerAvatar playerId={player.player_id} name={player.name} position={player.position} team={player.team} size={36} tier={player.tier} style={styles.avatarWrap} />
      {/* Shared PositionBadge (per-position semantic color, e.g. RB green /
          WR blue / TE orange) instead of a flat neutral pill — the concept
          gives each mini-card's position tag a distinct color, and
          PositionBadge is the app's one canonical source for that mapping
          (theme.ts positionColors), already used by every other player row
          on this same screen via PlayerIdentityRow. Wrapped so its own
          alignSelf:'flex-start' doesn't fight this card's centered layout. */}
      <View style={styles.bestAvailablePosBadgeWrap}>
        <PositionBadge position={position} size="sm" />
      </View>
      <PlayerName name={player.name ?? 'Unknown'} style={styles.bestAvailableName} />
      <View style={styles.bestAvailableFooterRow}>
        <AppText style={styles.bestAvailableScore}>{player.score != null ? Math.round(player.score) : '—'}</AppText>
        {note ? <AppText style={styles.bestAvailableCount}>{note}</AppText> : null}
      </View>
    </AnimatedCard>
  );
}

/**
 * Dense free-agent row shared by "All Free Agents" and the secondary
 * Stash/Watchlist/FAAB boards below it — canonical PlayerIdentityRow for
 * identity, a slot chip carrying this list's own rank, and a trailing
 * value/position-rank column. `bare` drops the rank slot + grouped-table
 * edge borders for the secondary board, whose rows already sit inside their
 * own labeled AnimatedCard group rather than a single continuous table.
 *
 * `grid`: coridian_'s 2-up compact card ask (Discord, 2026-10-09) for "All
 * Free Agents" — same PlayerIdentityRow props (`layout="grid"`) and the
 * exact same trailing chip set (score, position rank, OVR), reflowed into a
 * vertical card. Only wired up for the main free-agent list — the small
 * Stash/Watchlist/FAAB boards (`bare`) stay full-width rows inside their own
 * grouped card, where a handful of entries doesn't benefit from a grid.
 */
/**
 * Stable-prop list row: FlatList re-runs renderItem for every row on any parent
 * state change, so the row is memoised on primitives plus one stable callback.
 */
const FreeAgentListItem = React.memo(function FreeAgentListItem({
  player,
  index,
  isLast,
  grid,
  highlighted,
  onOpenPlayer,
}: {
  player: WaiverPlayer;
  index: number;
  isLast: boolean;
  grid: boolean;
  highlighted: boolean;
  onOpenPlayer: (player: WaiverPlayer) => void;
}) {
  return (
    <HighlightFrame active={highlighted}>
      <FreeAgentRow
        player={player}
        rank={index + 1}
        isFirst={index === 0}
        isLast={isLast}
        grid={grid}
        onPress={() => onOpenPlayer(player)}
      />
    </HighlightFrame>
  );
});

function FreeAgentRow({
  player,
  rank,
  isFirst,
  isLast,
  bare = false,
  grid = false,
  onPress,
}: {
  player: WaiverPlayer;
  rank: number;
  isFirst: boolean;
  isLast: boolean;
  bare?: boolean;
  grid?: boolean;
  onPress: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const injury = waiverInjuryDisplay(player.injury_status);
  const contextLine = player.injury_replacement_fit ? player.injury_replacement_note : waiverOpponentContext(player);
  const contextLineColor = player.injury_replacement_fit ? undefined : waiverOpponentContextColor(player, colors);
  const scoreText = player.score != null ? String(Math.round(player.score)) : '—';

  if (grid) {
    return (
      <GlassCard compact style={[styles.gridCell, player.stale_free_agent && styles.freeAgentStale]}>
        <PlayerIdentityRow
          layout="grid"
          playerId={player.player_id}
          name={player.name}
          position={player.position}
          team={player.team}
          tier={player.tier}
          slot={String(rank)}
          injuryLabel={injury.label}
          injuryTone={injury.tone}
          ruledOut={injury.ruledOut}
          contextLine={contextLine}
          contextLineColor={contextLineColor}
          trendingAddLabel={waiverTrendingAddLabel(player)}
          onPress={onPress}
        />
        <PressableScale accessibilityRole="button" onPress={onPress} style={styles.gridTrailingFooter}>
          <AppText style={styles.freeAgentValue}>{scoreText}</AppText>
          <View style={styles.freeAgentTrailingChips}>
            {player.position_rank ? (
              <View style={styles.positionRankPill}>
                <AppText style={styles.positionRankText}>
                  {player.position}
                  {player.position_rank}
                </AppText>
              </View>
            ) : null}
            <OverallRatingBadge rating={player.overall_rating} positionRank={player.position_rank} />
          </View>
        </PressableScale>
      </GlassCard>
    );
  }

  return (
    <View
      style={[
        bare ? styles.freeAgentRowBare : styles.freeAgentRow,
        !bare && isFirst && styles.freeAgentRowFirst,
        !bare && isLast && styles.freeAgentRowLast,
        !isLast && styles.freeAgentDivider,
        player.stale_free_agent && styles.freeAgentStale,
      ]}
    >
      <View style={styles.freeAgentIdentity}>
        <PlayerIdentityRow
          playerId={player.player_id}
          name={player.name}
          position={player.position}
          team={player.team}
          tier={player.tier}
          slot={bare ? undefined : String(rank)}
          injuryLabel={injury.label}
          injuryTone={injury.tone}
          ruledOut={injury.ruledOut}
          contextLine={contextLine}
          contextLineColor={contextLineColor}
          trendingAddLabel={waiverTrendingAddLabel(player)}
          onPress={onPress}
          showDivider={false}
        />
      </View>
      <PressableScale accessibilityRole="button" onPress={onPress} style={styles.freeAgentTrailing}>
        <AppText style={styles.freeAgentValue}>{scoreText}</AppText>
        <View style={styles.freeAgentTrailingChips}>
          {player.position_rank ? (
            <View style={styles.positionRankPill}>
              <AppText style={styles.positionRankText}>
                {player.position}
                {player.position_rank}
              </AppText>
            </View>
          ) : null}
          <OverallRatingBadge rating={player.overall_rating} positionRank={player.position_rank} />
        </View>
      </PressableScale>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  container: { flex: 1, backgroundColor: 'transparent', paddingTop: spacing.md },
  listWrap: { flex: 1 },
  notice: {
    fontSize: FS.bodySm,
    color: colors.textSecondary,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    lineHeight: 20,
  },
  discoveryCard: { marginHorizontal: spacing.lg, marginBottom: spacing.md, gap: spacing.sm },
  // Position used to be a full row of always-expanded pills — now one
  // compact dropdown button (FilterDropdownButton), matching Players'
  // treatment of the same filter pattern.
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  loading: { marginTop: spacing.xl },
  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  sectionBlock: { marginBottom: spacing.lg },
  needsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.xs },
  needsHeadline: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary, flexShrink: 1 },
  limitedNote: { fontSize: FS.label, lineHeight: 18, color: colors.warning, marginBottom: spacing.sm },
  compactGroupCard: { marginTop: spacing.sm, padding: spacing.sm },
  bestAvailableRow: { flexDirection: 'row', gap: spacing.sm, paddingRight: spacing.lg },
  bestAvailableCard: {
    width: 124,
    padding: spacing.sm,
    alignItems: 'center',
    gap: 2,
  },
  // Prestige label (left) <-> OVR badge (right). An untiered player renders
  // an empty spacer View in the label's place (rather than omitting the
  // whole row) so `justifyContent: 'space-between'` still pins the OVR
  // badge to the right instead of letting it drift to center/left, and
  // `minHeight` keeps the row from collapsing to 0 for an untiered player
  // with no rating either, so every card in the strip lines up the same.
  bestAvailableTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    minHeight: 14,
    marginBottom: spacing.xs,
  },
  bestAvailablePrestigeLabel: { fontSize: FS.caption, fontWeight: '800', flexShrink: 1 },
  avatarWrap: { marginRight: spacing.md },
  bestAvailablePosBadgeWrap: { alignSelf: 'center', marginTop: spacing.xs },
  // The most visually dominant text on the card (UI_HIERARCHY_DIRECTIVE.md
  // §11: player identity must outrank badges/chips) — larger and bolder
  // than the prestige label above it and the OVR badge's own text, even
  // though both of those sit higher in the layout.
  bestAvailableName: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary, marginTop: spacing.xs },
  bestAvailableFooterRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 },
  bestAvailableScore: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  bestAvailableCount: { fontSize: FS.caption, color: colors.textTertiary },
  // No marginTop here (unlike when this board rendered as the list's own
  // ListFooterComponent, trailing the whole page): it now sits directly
  // after Priority Adds' own sectionBlock, which already contributes
  // marginBottom: spacing.lg — an explicit top margin here would double that
  // gap into an oversized empty band between the two personalized-recommendation
  // sections (Magna Carta §7: avoid gaps with no information).
  secondaryLockWrap: { marginTop: 0, marginBottom: spacing.lg },
  secondaryBoard: { marginTop: 0 },
  moreCount: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
  listFilterRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  positionChips: { gap: spacing.sm, paddingVertical: spacing.xs },
  secondaryCaption: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 18, marginBottom: spacing.md },
  // Name line first (full width), value + chips on a second line, so names
  // never truncate to "Ja…" on phones.
  freeAgentRow: {
    flexDirection: 'column',
    alignItems: 'stretch',
    backgroundColor: colors.glass,
    paddingHorizontal: spacing.md,
    borderLeftWidth: StyleSheet.hairlineWidth * 1.5,
    borderRightWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.glassBorder,
  },
  freeAgentRowBare: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  freeAgentRowFirst: {
    borderTopWidth: StyleSheet.hairlineWidth * 1.5,
    borderTopLeftRadius: radii.md,
    borderTopRightRadius: radii.md,
  },
  freeAgentRowLast: {
    borderBottomWidth: StyleSheet.hairlineWidth * 1.5,
    borderBottomLeftRadius: radii.md,
    borderBottomRightRadius: radii.md,
  },
  freeAgentDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  // Dim, but not so far that secondary text drops under 3:1 contrast in light mode.
  freeAgentStale: { opacity: 0.75 },
  freeAgentIdentity: { alignSelf: 'stretch' },
  freeAgentTrailing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.xs, paddingBottom: spacing.xs },
  freeAgentValue: { fontSize: FS.titleSm, fontWeight: '700', color: colors.accent },
  beginnerIntro: { paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  largeTitleGap: { marginTop: spacing.sm, marginBottom: TITLE_BLOCK_GAP },
  // The head sits inside the list's horizontal padding; its own rows (header module, controls) carry their own, so the tab strip can run edge to edge.
  pageHead: { marginHorizontal: -spacing.lg },
  headerModule: { paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  headerBody: { gap: spacing.sm },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  statRow: { marginHorizontal: spacing.lg, marginBottom: spacing.md },
  headerSubtitle: { fontSize: FS.bodySm, color: colors.textSecondary, flexShrink: 1 },
  sleeperLink: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  viewSelectFull: { width: '100%' },
  controlRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  filterPills: { marginBottom: spacing.sm },
  freeAgentTrailingChips: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' },
  positionRankPill: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 1,
  },
  positionRankText: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
  // Grid (2-up compact card) mode — see FreeAgentRow's `grid` branch. Same
  // width/space-between approach as PlayersScreen's PlayerRankRow grid cell
  // (keeps an unpaired last card from stretching to double width).
  gridRow: { justifyContent: 'space-between', marginBottom: spacing.sm },
  gridCell: { width: '48%' },
  gridTrailingFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  });
}
