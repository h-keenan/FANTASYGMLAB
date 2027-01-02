import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCollegeInterest } from '../context/CollegeInterestContext';
import { FlatList, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { ReSettle } from '../components/Motion';
import PressableScale from '../components/PressableScale';
import CompactModule from '../components/CompactModule';
import PickGroupList from '../components/PickGroupList';
import DraftPickAssetRow from '../components/DraftPickAssetRow';
import { pickProvenance } from '../lib/pickGroups';
import AppText from '../components/AppText';
import GlassCard from '../components/GlassCard';
import PageFamilyTabs from '../components/PageFamilyTabs';
import ExpandingSearch from '../components/ExpandingSearch';
import PageControlRow, { ViewTabs } from '../components/PageControlRow';
import CollegeScoutingPanel from '../components/CollegeScoutingPanel';
import { needPositionsFrom, type ScoutingLens } from '../lib/scoutingLens';
import { useLatestGate } from '../lib/useLatestGate';
import { useFocusEffect, useScrollToTop } from '@react-navigation/native';
import { usePullRefresh } from '../lib/usePullRefresh';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { useHeaderHeight } from '@react-navigation/elements';

import { SkeletonList } from '../components/Skeleton';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import FilterSheet, { FilterChips } from '../components/FilterSheet';
import { ListEmpty } from '../components/ListControls';
import { listCountLabel } from '../lib/listControls';
import { activeFilterCount, clearFilters, singleValue, valuesFromSingles, type FilterGroup, type FilterValues } from '../lib/filterSheet';
import GridBackground from '../components/GridBackground';
import OverallRatingBadge from '../components/OverallRatingBadge';
import PlayerIdentityRow from '../components/PlayerIdentityRow';
import PlayerAccordionRow, { usePlayerAccordion } from '../components/PlayerAccordionRow';
import type { PlayerFact } from '../lib/playerAnatomy';
import { badgeFromInjury } from '../lib/playerBadges';
import UsageTrendPill from '../components/UsageTrendPill';
import ValuesCredit from '../components/ValuesCredit';
import { waiverInjuryDisplay } from '../components/WaiverRecommendationCard';
import { mergeSearchMatches, useLeaguePlayerSearchState } from '../lib/leaguePlayerSearch';
import {
  OVERALL_RATING_SORT_KEY,
  PLAYERS_AGE_FILTERS,
  PLAYERS_AVAILABILITY_FILTERS,
  PLAYERS_POSITION_FILTERS,
  PLAYERS_ROSTER_FILTERS,
  PLAYERS_STATUS_FILTERS,
  VALUE_SORT_KEY,
  buildPlayersSortOptions,
  filterPlayers,
  findPlayersStat,
  formatPlayersPercentile,
  formatPlayersStatValue,
  sortPlayers,
  type PlayersAgeFilter,
  type PlayersAvailabilityFilter,
  type PlayersRosterFilter,
  type PlayersSortMode,
  type PlayersSortOption,
  type PlayersStatusFilter,
} from '../lib/playersPresentation';
import { picksSummaryParts } from '../lib/playersModules';
import { api, type DraftPickAsset, type LeagueIdpValuesResponse, type RankedPlayer, type ValuationLens } from '../lib/api';
import { leagueServes } from '../lib/leaguePlatform';
import {
  IDP_CONFIDENCE_LABEL,
  idpMethodNote,
  idpRowSummary,
  idpRowsAsRankedPlayers,
  isIdpPositionFilter,
  playersPositionOptions,
} from '../lib/idpPresentation';
import { toUserErrorMessage } from '../lib/errorMessages';
import { useOrbClearance } from '../lib/orbLayout';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { usePlayerListViewMode } from '../lib/viewModePreference';
import { tradeShortcutsFor } from '../lib/tradeShortcuts';
import { useRosterOwnership } from '../lib/useRosterOwnership';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import ErrorState from '../components/ErrorState';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import Icon from '../components/Icon';

type Props = NativeStackScreenProps<RootStackParamList, 'Players'>;
type PlayersTab = 'players' | 'prospects';
const PLAYERS_VIEWS = ['Players', 'Prospects'] as const;

const POSITIONS = PLAYERS_POSITION_FILTERS;

/**
 * Compact icon actions for a Players row (tap-depth audit #1/#2) — web's
 * Players rows carry "Add to Trade" too. Rendered only when the caller
 * passes a handler, i.e. once ownership is known: Add to Trade for any
 * rostered player, Find trades only for the user's own.
 */
function RowTradeActions({
  playerName,
  onAddToTrade,
  onFindTrades,
  onCompare,
}: {
  playerName: string;
  onAddToTrade?: () => void;
  onFindTrades?: () => void;
  /** Opens Compare with this player as side A (web: "Compare with another player"; not offered for IDP rows). */
  onCompare?: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!onAddToTrade && !onFindTrades && !onCompare) return null;
  return (
    <View style={styles.rowActions}>
      {onAddToTrade ? (
        <PressableScale
          onPress={onAddToTrade}
          hitSlop={6}
          style={[styles.rowActionButton, styles.rowActionAccent]}
          accessibilityRole="button"
          accessibilityLabel={`Add ${playerName} to a trade`}
        >
          <Ionicons name="swap-horizontal-outline" size={18} color={colors.accent} />
        </PressableScale>
      ) : null}
      {onCompare ? (
        <PressableScale
          onPress={onCompare}
          hitSlop={6}
          style={styles.rowActionButton}
          accessibilityRole="button"
          accessibilityLabel={`Compare ${playerName} with another player`}
        >
          <Ionicons name="git-compare-outline" size={18} color={colors.accent} />
        </PressableScale>
      ) : null}
      {onFindTrades ? (
        <PressableScale
          onPress={onFindTrades}
          hitSlop={6}
          style={styles.rowActionButton}
          accessibilityRole="button"
          accessibilityLabel={`Find trades for ${playerName}`}
        >
          <Icon name="search" size="md" color={colors.accent} />
        </PressableScale>
      ) : null}
    </View>
  );
}

/**
 * Dense grouped-table row for the ranked player list — canonical
 * PlayerIdentityRow for identity (rank as the leading slot chip, tier +
 * opportunity classification, injury pill), plus a trailing value column
 * matching the value-first hierarchy every other ranked/board list on the
 * app now uses (see WaiversScreen's FreeAgentRow). Rows sit inside one
 * continuous bordered surface with hairline dividers rather than each being
 * its own card (Magna Carta §12) — with ~300 rows in play, an individually
 * bordered+animated card per row was also the main scroll-performance cost
 * this redesign removes.
 *
 * `grid`: coridian_'s 2-up compact card ask (Discord, 2026-10-09) for
 * screens that list a lot of players — same PlayerIdentityRow props (just
 * `layout="grid"`) and the exact same trailing chip set (score, position
 * rank, OVR, usage trend), only reflowed into a vertical card instead of a
 * grouped-table row. No information is dropped between the two modes.
 */
function PlayerRankRow({
  player,
  isFirst,
  isLast,
  grid = false,
  onPress,
  onAddToTrade,
  onFindTrades,
  onCompare,
  idpConfidence,
  sortFact,
  open = false,
  onToggle = () => {},
}: {
  open?: boolean;
  onToggle?: () => void;
  /** Set only for IDP rows: shows the projection basis instead of OVR. */
  idpConfidence?: string;
  /** The selected stat sort column's value for this row (hidden for Value/OVR), as an expanded-tile fact. */
  sortFact?: PlayerFact | null;
  player: RankedPlayer;
  isFirst: boolean;
  isLast: boolean;
  grid?: boolean;
  onPress: () => void;
  onAddToTrade?: () => void;
  onFindTrades?: () => void;
  onCompare?: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const injury = waiverInjuryDisplay(player.injury_status);
  const scoreText = player.score != null ? String(Math.round(player.score)) : '—';
  const tradeActions = (
    <RowTradeActions playerName={player.name ?? 'this player'} onAddToTrade={onAddToTrade} onFindTrades={onFindTrades} onCompare={onCompare} />
  );

  if (grid) {
    return (
      <GlassCard compact style={styles.gridCell}>
        <PlayerIdentityRow
          layout="grid"
          playerId={player.player_id}
          name={player.name}
          position={player.position}
          team={player.team}
          tier={player.tier}
          slot={player.overall_rank != null ? String(player.overall_rank) : '—'}
          opportunityLabel={player.opportunity_label}
          injuryLabel={injury.label}
          injuryTone={injury.tone}
          ruledOut={injury.ruledOut}
          onPress={onPress}
        />
        {/* Score/position-rank/OVR/usage-trend chips render as a sibling
            footer strip rather than through PlayerIdentityRow's own
            trailingValue prop, matching how the list-mode row above composes
            its own trailing block beside (not inside) PlayerIdentityRow. */}
        <View style={styles.gridFooterRow}>
        <PressableScale onPress={onPress} style={styles.gridTrailingFooter}>
          <AppText style={styles.playerScore}>{scoreText}</AppText>
          <View style={styles.playerTrailingChips}>
            {player.position && player.position_rank ? (
              <View style={styles.positionRankPill}>
                <AppText style={styles.positionRankText}>
                  {player.position}
                  {player.position_rank}
                </AppText>
              </View>
            ) : null}
            {idpConfidence ? (
              <View style={styles.positionRankPill}>
                <AppText style={styles.positionRankText}>{IDP_CONFIDENCE_LABEL[idpConfidence] ?? idpConfidence}</AppText>
              </View>
            ) : (
              <OverallRatingBadge rating={player.overall_rating} positionRank={player.position_rank} />
            )}
            {player.usage_trend ? <UsageTrendPill trend={player.usage_trend} /> : null}
          </View>
        </PressableScale>
        {tradeActions}
        </View>
      </GlassCard>
    );
  }

  // List layout: the shared inline-accordion player row (compact two-line row, one open at a time, swells into a tile).
  const extraFacts: PlayerFact[] = [];
  if (player.position && player.position_rank) extraFacts.push({ key: 'posrank', label: 'Pos rank', value: `${player.position}${player.position_rank}` });
  // Defenders: the projected points ride the one meta line ("8.4 ppg"), the points over replacement open with the row, and the
  // rank at his position is the value caption. The same on the web (lib/idpPresentation.ts idpRowSummary).
  const idpSummary = idpConfidence ? idpRowSummary(player) : null;
  if (idpSummary?.pointsOverReplacement) extraFacts.push({ key: 'idp_por', label: 'Pts vs repl', value: idpSummary.pointsOverReplacement });
  if (idpConfidence) extraFacts.push({ key: 'basis', label: 'Basis', value: IDP_CONFIDENCE_LABEL[idpConfidence] ?? idpConfidence });
  if (player.usage_trend) extraFacts.push({ key: 'usage', label: 'Usage', value: player.usage_trend.label ?? 'Trending' });
  if (sortFact) extraFacts.push(sortFact);
  const injuryKind = badgeFromInjury(injury.label);
  return (
    <View style={[styles.playerRow, isFirst && styles.playerRowFirst, isLast && styles.playerRowLast]}>
      <PlayerAccordionRow
        player={{ id: player.player_id, name: player.name ?? 'Player', position: player.position, team: player.team, age: player.age, tier: player.tier }}
        mode="desk"
        shortName
        value={player.score ?? null}
        ovr={idpConfidence ? null : player.overall_rating ?? null}
        positionRank={idpConfidence ? player.position_rank ?? null : undefined}
        ppg={idpSummary?.ppg ?? undefined}
        extraFacts={extraFacts}
        badges={injuryKind ? [{ kind: injuryKind, detail: injury.label }] : []}
        open={open}
        onToggle={onToggle}
        onOpenProfile={onPress}
      >
        {tradeActions}
      </PlayerAccordionRow>
    </View>
  );
}

/** How long the loaded rankings count as fresh when the page regains focus. */
const PLAYERS_FRESH_MS = 60_000;

export default function PlayersScreen({ route, navigation }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  // Tapping the open Players tab in the footer scrolls the list to the top (after popping the tab's stack to this page).
  const listRef = useRef<FlatList>(null);
  useScrollToTop(listRef);
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { leagueId, leagueName } = route.params;
  // Players and Prospects tabs (College Scouting is now the Prospects tab): `tab: 'prospects'` from the orb, the Today prompt, More.
  const requestedTab = route.params.tab;
  const [tab, setTab] = useState<PlayersTab>(requestedTab ?? 'players');
  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [requestedTab]);
  const { lens, lensReady } = useValuationLens(leagueId);
  // Prospects' "For my league" overlay (needs + your pick slots), loaded the first time the tab opens; best-effort.
  // Stored with the league and lens it was built for: another league or lens never shows these tags, and a re-read replaces them.
  const scoutingKey = `${leagueId}:${lens}`;
  const [scoutingRead, setScoutingRead] = useState<{ key: string; lens: ScoutingLens; at: number } | null>(null);
  const [scoutingReload, setScoutingReload] = useState(0);
  const scoutingLens = scoutingRead?.key === scoutingKey ? scoutingRead.lens : null;
  const scoutingReadAt = useRef(0);
  scoutingReadAt.current = scoutingRead?.key === scoutingKey ? scoutingRead.at : 0;
  useEffect(() => {
    if (tab !== 'prospects' || !lensReady) return;
    let cancelled = false;
    Promise.all([
      api.getLeagueDraftPicks(leagueId, { lens }).then((r) => r.picks, () => [] as DraftPickAsset[]),
      api.getMyRoster(leagueId).then((r) => String(r?.roster?.roster_id ?? ''), () => ''),
      api.getLeagueMyTeamNeeds(leagueId, { lens }).then((r) => r?.position_groups ?? null, () => null),
    ]).then(([picks, rosterId, needs]) => {
      if (cancelled) return;
      const myPicks = rosterId ? picks.filter((pick) => pick.owner_roster_id === rosterId) : [];
      if (needs || myPicks.length) setScoutingRead({ key: scoutingKey, lens: { needPositions: needPositionsFrom(needs), myPicks }, at: Date.now() });
    });
    return () => {
      cancelled = true;
    };
  }, [tab, leagueId, lens, lensReady, scoutingKey, scoutingReload]);
  const [position, setPosition] = useState('ALL');
  const [ageFilter, setAgeFilter] = useState<PlayersAgeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<PlayersStatusFilter>('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState<PlayersAvailabilityFilter>('ALL');
  const [rosterFilter, setRosterFilter] = useState<PlayersRosterFilter>('ALL');
  const [sortKey, setSortKey] = useState<string>(VALUE_SORT_KEY);
  const [sortMode, setSortMode] = useState<PlayersSortMode>('raw');
  const [picks, setPicks] = useState<DraftPickAsset[]>([]);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const filtersRef = useRef<View>(null);
  const [players, setPlayers] = useState<RankedPlayer[] | null>(null);
  const [idp, setIdp] = useState<LeagueIdpValuesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const { viewMode, setViewMode } = usePlayerListViewMode('players');
  const ownership = useRosterOwnership(leagueId);
  const rosteredPlayerIds = ownership?.rosteredPlayerIds;
  const rosterOwnershipKnown = Boolean(rosteredPlayerIds && rosteredPlayerIds.size > 0);
  useEffect(() => {
    if (!lensReady) return undefined;
    let cancelled = false;
    api.getLeagueDraftPicks(leagueId, { lens }).then(
      (r) => { if (!cancelled) setPicks(r.picks); },
      () => { if (!cancelled) setPicks([]); },
    );
    return () => { cancelled = true; };
  }, [leagueId, lens, lensReady]);
  const accordion = usePlayerAccordion();
  const { openId: accordionOpenId, toggle: toggleAccordionRow } = accordion;
  const onNavigateTrades = useCallback(
    (player: RankedPlayer, initialTab: 'make' | 'search' | 'compare') =>
      initialTab === 'compare'
        ? navigation.navigate('PlayerCompare', { player, leagueId, leagueName })
        : navigation.navigate('Trades', { leagueId, leagueName, initialTab, tradePlayer: player }),
    [navigation, leagueId, leagueName],
  );

  useScreenHeaderTitle(navigation, 'Players', leagueName);

  // Pull to refresh and the return-to-page re-read keep the list on screen (no skeleton) and keep it if the read fails.
  const loadedAt = useRef(0);
  // A refresh answer only lands if it is the newest refresh AND no full load for another league or lens started meanwhile.
  const refreshGate = useLatestGate();
  const quietRefresh = useCallback(async () => {
    const isCurrent = refreshGate.begin();
    try {
      const result = await api.getLeagueRankings(leagueId, { lens, limit: 300 });
      if (!isCurrent()) return;
      setPlayers(result.players);
      loadedAt.current = Date.now();
    } catch {
      // The list already on screen stays.
    }
  }, [leagueId, lens, refreshGate]);
  const pull = usePullRefresh(quietRefresh);
  useFocusEffect(
    useCallback(() => {
      if (lensReady && loadedAt.current > 0 && Date.now() - loadedAt.current >= PLAYERS_FRESH_MS) void quietRefresh();
      // Prospects tags (needs and your picks) change when picks move elsewhere: read them again after the same minute.
      if (tab === 'prospects' && scoutingReadAt.current > 0 && Date.now() - scoutingReadAt.current >= PLAYERS_FRESH_MS) {
        setScoutingReload((n) => n + 1);
      }
    }, [lensReady, quietRefresh, tab]),
  );

  useEffect(() => {
    if (!lensReady) return undefined;
    let cancelled = false;
    refreshGate.cancel(); // a refresh still out for the previous league or lens must not land under this one
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const result = await api.getLeagueRankings(leagueId, { lens, limit: 300 });
        if (!cancelled) {
          setPlayers(result.players);
          loadedAt.current = Date.now();
        }
        // Optional: non-IDP leagues get `idp: false`; a failure leaves offense untouched.
        const idpResult = leagueServes(leagueId, '/idp/values') ? await api.getLeagueIdpValues(leagueId).catch(() => null) : null;
        if (!cancelled) setIdp(idpResult);
      } catch (err) {
        if (!cancelled) setError(toUserErrorMessage(err, 'Failed to load players.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, lensReady, reloadToken, refreshGate]);

  // Defenders only form the pool under a DL/LB/DB chip, so offensive ranks
  // never mix with the model-value scale.
  const idpPlayers = useMemo(() => idpRowsAsRankedPlayers(idp), [idp]);
  const idpConfidenceById = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of idp?.players ?? []) map.set(row.player_id, row.confidence);
    return map;
  }, [idp]);
  const positionOptions = useMemo(() => playersPositionOptions(POSITIONS, idp), [idp]);
  const idpSelected = idpPlayers.length > 0 && isIdpPositionFilter(position);

  // The rankings window is the top 300; search also asks the server so a lower-ranked
  // player (e.g. a rookie backup) is found instead of silently absent.
  const [searchAttempt, setSearchAttempt] = useState(0);
  const searchState = useLeaguePlayerSearchState(leagueId, lens, search, { attempt: searchAttempt });
  const searchMatches = searchState.players;

  const offensePool = useMemo(
    () => (players ? mergeSearchMatches(players, searchMatches) : null),
    [players, searchMatches],
  );
  const pool = idpSelected ? idpPlayers : offensePool;
  const filtered = useMemo(
    () =>
      pool
        ? filterPlayers(pool, { search, position, ageFilter, statusFilter, availabilityFilter, rosterFilter, rosteredPlayerIds })
        : [],
    [pool, search, position, ageFilter, statusFilter, availabilityFilter, rosterFilter, rosteredPlayerIds],
  );
  // Sort options reflect the stats the filtered pool carries; a stale key falls back to Value.
  const sortOptions = useMemo(() => buildPlayersSortOptions(filtered), [filtered]);
  const activeSortOption: PlayersSortOption = sortOptions.find((option) => option.key === sortKey) ?? sortOptions[0];
  const sortedPlayers = useMemo(
    () => sortPlayers(filtered, activeSortOption.key, sortMode),
    [filtered, activeSortOption.key, sortMode],
  );
  const lastIndex = sortedPlayers.length - 1;
  const renderPlayerItem = useCallback(
    ({ item, index }: { item: RankedPlayer; index: number }) => {
      // Trade shortcuts are offense-only until the trade engines value defenders.
      const shortcuts = idpSelected
        ? { canAddToTrade: false, canFindTrades: false }
        : tradeShortcutsFor(item.player_id, ownership);
      let sortFactLabel: string | undefined;
      let sortFactValue: string | undefined;
      if (activeSortOption.key !== VALUE_SORT_KEY && activeSortOption.key !== OVERALL_RATING_SORT_KEY) {
        const stat = findPlayersStat(item, activeSortOption.key);
        if (stat) {
          const pct = sortMode === 'percentile';
          sortFactLabel = `${stat.label}${pct ? ' pct' : ''}`;
          sortFactValue = pct ? (stat.percentile != null ? formatPlayersPercentile(stat.percentile) : '—') : formatPlayersStatValue(stat);
        }
      }
      return (
        <PlayerListItem
          item={item}
          sortFactLabel={sortFactLabel}
          sortFactValue={sortFactValue}
          index={index}
          isLast={index === lastIndex}
          grid={viewMode === 'grid'}
          open={accordionOpenId === item.player_id}
          idpConfidence={idpSelected ? idpConfidenceById.get(item.player_id) ?? 'low' : undefined}
          canAddToTrade={shortcuts.canAddToTrade}
          canFindTrades={shortcuts.canFindTrades}
          leagueId={leagueId}
          leagueName={leagueName}
          onToggleRow={toggleAccordionRow}
          onOpenPlayer={openQuickView}
          onNavigateTrades={onNavigateTrades}
        />
      );
    },
    [idpSelected, ownership, activeSortOption.key, sortMode, lastIndex, viewMode, accordionOpenId, idpConfidenceById, leagueId, leagueName, toggleAccordionRow, openQuickView, onNavigateTrades],
  );

  // One Filters button instead of four dropdown pills (FilterSheet, same groups as web).
  const filterGroups = useMemo<FilterGroup[]>(
    () => [
      { id: 'position', label: 'Position', anyValue: 'ALL', options: positionOptions.map((pos) => ({ value: pos, label: pos === 'ALL' ? 'Any' : pos })) },
      { id: 'age', label: 'Age', anyValue: 'ALL', options: PLAYERS_AGE_FILTERS.map((option) => ({ value: option, label: option === 'ALL' ? 'Any age' : option })) },
      { id: 'status', label: 'Status', anyValue: 'ALL', options: PLAYERS_STATUS_FILTERS.map((option) => ({ value: option, label: option === 'ALL' ? 'Any status' : option })) },
      { id: 'health', label: 'Health', anyValue: 'ALL', options: PLAYERS_AVAILABILITY_FILTERS.map((option) => ({ value: option, label: option === 'ALL' ? 'Any health' : option })) },
      { id: 'roster', label: 'Roster', anyValue: 'ALL', hidden: !rosterOwnershipKnown, options: PLAYERS_ROSTER_FILTERS.map((option) => ({ value: option, label: option === 'ALL' ? 'Any roster status' : option })) },
      { id: 'sort', label: 'Sort by', anyValue: VALUE_SORT_KEY, options: sortOptions.map((option) => ({ value: option.key, label: option.label })) },
      { id: 'sortMode', label: 'Stat view', anyValue: 'raw', hidden: !activeSortOption.supportsPercentile, options: [{ value: 'raw', label: 'Raw' }, { value: 'percentile', label: 'Percentile' }] },
      { id: 'layout', label: 'Layout', anyValue: 'list', options: [{ value: 'list', label: 'List' }, { value: 'grid', label: 'Grid' }] },
    ],
    [positionOptions, rosterOwnershipKnown, sortOptions, activeSortOption.supportsPercentile],
  );
  const filterValues = useMemo(
    () => valuesFromSingles(filterGroups, { position, age: ageFilter, status: statusFilter, health: availabilityFilter, roster: rosterFilter, sort: activeSortOption.key, sortMode, layout: viewMode }),
    [filterGroups, position, ageFilter, statusFilter, availabilityFilter, rosterFilter, activeSortOption.key, sortMode, viewMode],
  );
  // How many players a draft selection would show, so Apply can say "Show 24 results".
  // Sorting and the list/grid layout do not narrow the list, so they are not a "filter on" for the nothing-found copy.
  const filtersOn = activeFilterCount(filterGroups.slice(0, 5), filterValues);
  const applyFilters = (next: FilterValues) => {
    setPosition(singleValue(filterGroups[0], next));
    setAgeFilter(singleValue(filterGroups[1], next) as PlayersAgeFilter);
    setStatusFilter(singleValue(filterGroups[2], next) as PlayersStatusFilter);
    setAvailabilityFilter(singleValue(filterGroups[3], next) as PlayersAvailabilityFilter);
    setRosterFilter(singleValue(filterGroups[4], next) as PlayersRosterFilter);
    setSortKey(singleValue(filterGroups[5], next));
    setSortMode(singleValue(filterGroups[6], next) as PlayersSortMode);
    setViewMode(singleValue(filterGroups[7], next) as 'list' | 'grid');
  };
  const filterResultCount = (draft: FilterValues): number | null => {
    const draftPosition = singleValue(filterGroups[0], draft);
    const draftIdp = idpPlayers.length > 0 && isIdpPositionFilter(draftPosition);
    const draftPool = draftIdp ? idpPlayers : offensePool;
    if (!draftPool) return null;
    return filterPlayers(draftPool, {
      search,
      position: draftPosition,
      ageFilter: singleValue(filterGroups[1], draft) as PlayersAgeFilter,
      statusFilter: singleValue(filterGroups[2], draft) as PlayersStatusFilter,
      availabilityFilter: singleValue(filterGroups[3], draft) as PlayersAvailabilityFilter,
      rosterFilter: singleValue(filterGroups[4], draft) as PlayersRosterFilter,
      rosteredPlayerIds,
    }).length;
  };

  // College football turned off in Settings: the Prospects view is not offered (it stays reachable if this screen was opened on it).
  const { status: collegeInterest } = useCollegeInterest();
  const showViewSelect = collegeInterest !== 'no' || tab === 'prospects';
  const viewSelect = !showViewSelect ? null : (
    <ViewTabs<(typeof PLAYERS_VIEWS)[number]>
      options={PLAYERS_VIEWS}
      value={tab === 'prospects' ? 'Prospects' : 'Players'}
      onChange={(label) => setTab(label === 'Prospects' ? 'prospects' : 'players')}
      testID="players-view-select"
    />
  );

  const picksModule = picks.length > 0 ? (
          <CompactModule
            id="players.picks"
            title="Draft picks"
            testID="players-picks"
            parts={picksSummaryParts(picks.map((pick) => ({ label: pick.label, season: pick.season ?? null, score: pick.score ?? null })))}
          >
            <PickGroupList
              picks={picks}
              renderPick={(pick, isLast) => (
                <DraftPickAssetRow
                  pickId={pick.pick_id}
                  round={pick.round}
                  label={pick.label}
                  projectedRange={pick.projected_pick_range}
                  pickTier={pick.pick_tier}
                  contextLine={pickProvenance(pick, { showOwner: true })}
                  trailingValue={pick.score != null ? String(Math.round(pick.score)) : '—'}
                  showChevron
                  onPress={() => navigation.navigate('PickDetail', { pick, leagueId, leagueName })}
                  showDivider={!isLast}
                />
              )}
            />
          </CompactModule>
  ) : null;

  return (
    <View style={[styles.container, { paddingTop: headerHeight }]}>
      <GridBackground />
      <PageFamilyTabs family="team" active="players" leagueId={leagueId} leagueName={leagueName} />
      {tab === 'prospects' ? (
        <ScrollView {...FOOTER_SCROLL} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.prospectsContent, { paddingBottom: orbClearance }]}>
          <CollegeScoutingPanel leading={viewSelect} lens={scoutingLens} />
          {picksModule}
        </ScrollView>
      ) : (
      <>
      <View style={styles.controls}>
        <PageControlRow testID="players-controls">
          {searchOpen ? null : viewSelect}
          <ExpandingSearch value={search} onChange={setSearch} open={searchOpen} onOpenChange={setSearchOpen} label="Search players" placeholder="Search players" />
          {searchOpen ? null : <FilterSheet round showChips={false} triggerRef={filtersRef} groups={filterGroups} values={filterValues} resultCount={filterResultCount} onApply={applyFilters} />}
        </PageControlRow>
        <FilterChips groups={filterGroups} values={filterValues} onApply={applyFilters} fallbackRef={filtersRef} />
      </View>
      {/* One state at a time: loading, or the failure with its retry, or the list (whose own empty state is only for a real empty result). */}
      {error ? (
        <ErrorState compact title="Couldn't load players" message={error} onRetry={() => setReloadToken((n) => n + 1)} />
      ) : loading ? (
        <SkeletonList label="players" count={7} />
      ) : (
        <ReSettle changeKey={`${activeSortOption.key}:${sortMode}:${sortedPlayers.slice(0, 24).map((p) => p.player_id).join(',')}`}>
        <FlatList {...FOOTER_SCROLL}
          ref={listRef}
          refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} tintColor={colors.textSecondary} />}
          keyboardShouldPersistTaps="handled"
          // Forces a clean remount on toggle — RN's FlatList explicitly does
          // not support changing `numColumns` on the fly (its own invariant
          // warning says to change `key` instead), since the internal row
          // layout math is set up once per mount.
          key={viewMode}
          data={sortedPlayers}
          keyExtractor={(item) => item.player_id}
          extraData={accordionOpenId}
          numColumns={viewMode === 'grid' ? 2 : 1}
          columnWrapperStyle={viewMode === 'grid' ? styles.gridRow : undefined}
          contentContainerStyle={[styles.listContent, { paddingBottom: orbClearance }]}
          initialNumToRender={5}
          maxToRenderPerBatch={4}
          windowSize={7}
          renderItem={renderPlayerItem}
          ListFooterComponent={
            <>
            {picksModule}
            {sortedPlayers.length > 0 ? (
              <>
                {idpSelected ? <AppText style={styles.idpNote}>{idpMethodNote(idp)}</AppText> : null}
                <AppText style={styles.idpNote} testID="players-result-count">{`${listCountLabel(sortedPlayers.length, position)}, sorted by ${activeSortOption.label}`}</AppText>
                <AppText style={styles.idpNote}>{"Ranked by value for this league's scoring, roster, and format settings. OVR percentiles a player against others at their position; tap any player for the full breakdown."}</AppText>
                <ValuesCredit freshness={['values', 'injuries']} />
              </>
            ) : null}
            </>
          }
          ListEmptyComponent={
            // Ranked below the loaded window: the server search is still running or failed, which is not "no match".
            search.trim() && searchState.pending ? (
              <SkeletonList label="matching players" count={3} />
            ) : search.trim() && searchState.failed ? (
              <RefreshFailedStrip text="Couldn't search every player." onRetry={() => setSearchAttempt((n) => n + 1)} testID="players-search-failed" />
            ) : (
            <ListEmpty
              query={search}
              position={position}
              filtersOn={filtersOn}
              onClearSearch={() => setSearch('')}
              onClearFilters={() => applyFilters(clearFilters())}
            />
            )
          }
        />
        </ReSettle>
      )}
      </>
      )}
    </View>
  );
}

type PlayerListItemProps = {
  item: RankedPlayer;
  index: number;
  isLast: boolean;
  grid: boolean;
  open: boolean;
  idpConfidence?: string;
  sortFactLabel?: string;
  sortFactValue?: string;
  canAddToTrade: boolean;
  canFindTrades: boolean;
  leagueId: string;
  leagueName: string;
  onToggleRow: (playerId: string) => void;
  onOpenPlayer: (player: RankedPlayer, options: { leagueId: string; leagueName: string }) => void;
  onNavigateTrades: (player: RankedPlayer, initialTab: 'make' | 'search' | 'compare') => void;
};

/**
 * One list row with stable, primitive props. FlatList re-runs renderItem for every
 * row on any parent state change (search text, accordion, sort), so row identity is
 * what has to hold still: handlers are bound here, inside the memo, and the parent
 * passes stable callbacks plus the row's own primitives.
 */
const PlayerListItem = React.memo(function PlayerListItem({
  item, index, isLast, grid, open, idpConfidence, sortFactLabel, sortFactValue, canAddToTrade, canFindTrades, leagueId, leagueName,
  onToggleRow, onOpenPlayer, onNavigateTrades,
}: PlayerListItemProps) {
  return (
    <PlayerRankRow
      idpConfidence={idpConfidence}
      sortFact={sortFactLabel && sortFactValue ? { key: 'sorted-stat', label: sortFactLabel, value: sortFactValue } : null}
      player={item}
      isFirst={index === 0}
      isLast={isLast}
      grid={grid}
      open={open}
      onToggle={() => onToggleRow(item.player_id)}
      onPress={() => onOpenPlayer(item, { leagueId, leagueName })}
      onAddToTrade={canAddToTrade ? () => onNavigateTrades(item, 'make') : undefined}
      onFindTrades={canFindTrades ? () => onNavigateTrades(item, 'search') : undefined}
      onCompare={idpConfidence ? undefined : () => onNavigateTrades(item, 'compare')}
    />
  );
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  container: { flex: 1, backgroundColor: 'transparent' },
  controls: { paddingHorizontal: spacing.lg },
  prospectsContent: { paddingHorizontal: spacing.lg },
  discoveryCard: { marginHorizontal: spacing.lg, marginBottom: spacing.md, gap: spacing.sm },
  // Position/Age/Status/Availability now render as one wrapping row of
  // compact dropdown buttons (FilterDropdownButton) instead of four full
  // rows of always-expanded pills — coridian_, Discord: "these filter pills
  // need to be grouped and turn into drop down menus because this is
  // ridiculous."
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    alignItems: 'center',
  },
  rankingsLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.xs },
  rankingsLabelText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary },
  positionRow: { gap: spacing.xs, paddingVertical: 2 },
  positionPill: { minHeight: 44, paddingHorizontal: spacing.lg, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.borderStrong },
  positionPillOn: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
  positionPillText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  loading: { marginTop: spacing.xl },
  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  // One grouped glass surface made of the rows themselves (first/last round the corners): no blur per row in a scrolling list.
  playerRow: {
    backgroundColor: colors.glass,
    borderLeftWidth: StyleSheet.hairlineWidth * 1.5,
    borderRightWidth: StyleSheet.hairlineWidth * 1.5,
    borderColor: colors.glassBorder,
  },
  playerRowFirst: {
    borderTopWidth: StyleSheet.hairlineWidth * 1.5,
    borderTopLeftRadius: radii.md,
    borderTopRightRadius: radii.md,
  },
  playerRowLast: {
    borderBottomWidth: StyleSheet.hairlineWidth * 1.5,
    borderBottomLeftRadius: radii.md,
    borderBottomRightRadius: radii.md,
  },
  playerRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  playerIdentity: { flex: 1 },
  playerTrailing: { alignItems: 'flex-end', gap: 3, paddingLeft: spacing.sm },
  playerScore: { fontSize: FS.titleSm, fontWeight: '700', color: colors.accent },
  playerTrailingChips: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' },
  positionRankPill: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 1,
  },
  positionRankText: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
  // Grid (2-up compact card) mode — see PlayerRankRow's `grid` branch.
  // `flex: 1` + a `spacing.sm` column gap so the 2-up gutter matches the
  // vertical gap (the old `width: '48%'` left a ~14pt gutter at phone
  // width); `maxWidth: '50%'` keeps an unpaired last card (odd total count)
  // from stretching to double width.
  gridRow: { gap: spacing.sm, marginBottom: spacing.sm },
  gridCell: { flex: 1, maxWidth: '50%' },
  gridFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
    paddingTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  gridTrailingFooter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: spacing.xs },
  // 40pt tap target (phone layout audit).
  rowActionButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  // Add-to-trade is the row's primary action: accent border + 12% tint (web parity).
  rowActionAccent: { borderWidth: 1, borderColor: colors.accent, borderRadius: radii.sm, backgroundColor: `${colors.accent}1F` },
  idpNote: { fontSize: FS.caption, color: colors.textTertiary, textAlign: 'center', marginTop: spacing.sm, paddingHorizontal: spacing.md },
  error: { color: colors.danger, textAlign: 'center', marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  });
}
