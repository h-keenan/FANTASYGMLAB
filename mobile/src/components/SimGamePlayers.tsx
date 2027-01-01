import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import EmptyState from './EmptyState';
import Input from './Input';
import { GradeBar, GradeTile } from './LetterGrade';
import MetricCard from './MetricCard';
import { simAsOfSeason } from '../lib/simAsOf';
import PlayerQuickViewSheet, { Section as PqvSection, type SimPqvSections } from './PlayerQuickViewSheet';
import { SimPlayerHistory } from './SimPlayerHistory';
import { SimRealHistory } from './SimRealHistory';
import { SimSimSeasons } from './SimSimSeasons';
import SimScoutingSections from './SimScoutingSections';
import WeeklyPointsChart from './WeeklyPointsChart';
import { ReviewGlyphChip } from './SeasonReviewSections';
import FilterSheet from './FilterSheet';
import { singleValue } from '../lib/filterSheet';
import { SkeletonCard } from './Skeleton';
import { SimDraftRow } from './SimDraftBoard';
import { subscribeSimPlayerSearchFocus, takeSimPlayerSearchFocus } from '../lib/simSearchFocus';
import { SimToneBadge, createSimStyles, useSimDebounced } from './SimGameParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { stubPlayer } from '../lib/playerQuickView';
import { SIM_WINDOW_STEP, simWindow } from '../lib/simLayout';
import { simSuppressedBadges } from '../lib/simDraft';
import { simShowsGrades, simShowsProjections, type SimCaps } from '../lib/simSource';
import { realHeroTiles } from '../lib/simReal';
import { simWeeklySeries, simAvailabilityLine, simHeaderTags, simHeroGrade, simHeroTiles, simOutlookTiles, simProfileRead, simRosLine } from '../lib/simPlayerSheet';
import { PLAYER_SEARCH_DEBOUNCE_MS } from '../lib/leaguePlayerSearch';
import {
  SIM_PAGE_SIZE,
  SIM_POSITIONS,
  SIM_SORT_OPTIONS,
  simStatusOptions,
  simDefaultFilter,
  simFilterGroups,
  simFilterSummary,
  simFilterValues,
  simFilterQuery,
  simFilterReducer,
  simFmtPts,
  simHeadshotId,
  simIfStartsHint,
  simPlayerTags,
  simOwnerLabel,
  simOwnerTone,
  simRoleBadge,
  simPageCount,
  simShowMoreStep,
  simPlayerStatusLabel,
  type SimGamePlayer,
  type SimPlayerDetailResponse,
  type SimPlayerFilter,
  type SimPlayerSort,
  type SimPlayerStatusFilter,
  type SimPosFilter,
} from '../lib/simGame';
import { spacing, FS } from '../theme';
import RefreshFailedStrip from './RefreshFailedStrip';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';

/**
 * Searchable, filterable, sortable list of every player in the game: owner
 * (you / AI team / free agent), projection and value. Used as the draft board
 * (status fixed to "available") and as the weekly Players tab. Server-side
 * paging and filtering (GET /players); a changed filter returns to page 1
 * (simFilterReducer) and a late response for an old filter is ignored.
 */
export function SimPlayerBrowser({
  gameId,
  fixedStatus,
  initial,
  actions,
  onOpen,
  refreshKey = 0,
  onItems,
  emptyTitle = 'No players match',
  week = 0,
  blockEnabled = false,
  sorts = SIM_SORT_OPTIONS,
  positions = SIM_POSITIONS.map((pos) => ({ label: pos as string, value: pos as SimPosFilter })),
}: {
  gameId: string;
  /** Positions this league plays (no K / DEF chips when it has no such slot). */
  /** Filter segments after "All" (simFilterPositionsFor). */
  positions?: { label: string; value: SimPosFilter }[];
  /** Current game week, to flag a bye that is close. */
  week?: number;
  /** The game has a trade block: adds the "On the block" status filter. */
  blockEnabled?: boolean;
  /** The sort choices (simSortOptionsFor): a real league has no projection, grade or ADP to sort by. */
  sorts?: { value: SimPlayerSort; label: string }[];
  /** Lock the status filter (the draft board is always free agents). */
  fixedStatus?: SimPlayerStatusFilter;
  initial?: Partial<SimPlayerFilter>;
  actions?: (player: SimGamePlayer) => ReactNode;
  onOpen: (player: SimGamePlayer) => void;
  /** Bump to refetch after a pick / add / trade. */
  refreshKey?: number;
  onItems?: (items: SimGamePlayer[]) => void;
  emptyTitle?: string;
}) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [filter, dispatch] = useReducer(simFilterReducer, simDefaultFilter({ status: fixedStatus ?? '', ...initial }));
  const [text, setText] = useState(filter.q);
  // "Search players" in the game header / menu lands here with the cursor in the box (lib/simSearchFocus.ts).
  const [focusNonce, setFocusNonce] = useState(() => (takeSimPlayerSearchFocus() ? 1 : 0));
  useEffect(() => subscribeSimPlayerSearchFocus(() => setFocusNonce((n) => n + 1)), []);
  const debouncedText = useSimDebounced(text, PLAYER_SEARCH_DEBOUNCE_MS);
  const [items, setItems] = useState<SimGamePlayer[]>([]);
  const [total, setTotal] = useState(0);
  // The last answer and the filter it was for: when the filter moves on, the rows (or error) on screen belong to the old one, so
  // the list shows as loading again until the new answer lands, never the old filter's result at full strength.
  const [answer, setAnswer] = useState<{ key: string | null; status: 'ready' | 'error' }>({ key: null, status: 'ready' });
  const [attempt, setAttempt] = useState(0);
  // A later page is being read ("Show more" waits for it), and a bump that asks for the same page again after it failed.
  const [pageBusy, setPageBusy] = useState(false);
  const [pageRetry, setPageRetry] = useState(0);
  // A failed re-read or "Show more" keeps the rows on screen with a Retry strip (lib/loadState.ts); only a failed read for a
  // filter that has no rows of its own yet is an error, so another filter's rows are never shown as this one's.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const itemsFilterKey = useRef<string | null>(null);
  // A new page or filter starts at the top window again (the window is keyed to the filter).
  // One "Show more" control: it reveals rows already loaded and, once they are all shown, loads the next server page and appends it.
  const windowKey = [filter.pos, filter.sort, filter.q, filter.status].join('|');
  const [win, setWin] = useState({ key: windowKey, n: SIM_WINDOW_STEP });
  const visible = win.key === windowKey ? win.n : SIM_WINDOW_STEP;
  const filterGroups = useMemo(
    () => simFilterGroups({ positions, sorts, statuses: !fixedStatus ? simStatusOptions(blockEnabled) : null, defaultSort: initial?.sort ?? 'projection' }),
    [positions, sorts, fixedStatus, blockEnabled, initial?.sort],
  );
  const filterValues = useMemo(() => simFilterValues(filterGroups, filter), [filterGroups, filter]);
  const filterSummary = simFilterSummary(filterGroups, filterValues);
  const state: 'loading' | 'ready' | 'error' = answer.key !== windowKey ? 'loading' : answer.status;
  const suppressed = simSuppressedBadges(items);
  const rows = simWindow(items, visible);

  useEffect(() => {
    dispatch({ type: 'q', value: debouncedText });
  }, [debouncedText]);

  const query = useMemo(() => simFilterQuery({ ...filter, status: fixedStatus ?? filter.status }), [filter, fixedStatus]);

  const lastRefresh = useRef(`${refreshKey}|${attempt}`);
  useEffect(() => {
    const controller = new AbortController();
    const refreshed = lastRefresh.current !== `${refreshKey}|${attempt}`;
    lastRefresh.current = `${refreshKey}|${attempt}`;
    if (refreshed && filter.page > 1) {
      // A pick / add / retry: start again from the first page so the rows already shown are not stale.
      dispatch({ type: 'page', value: 1 });
      return undefined;
    }
    setRefreshFailed(false);
    setPageBusy(filter.page > 1);
    api
      .getSimGamePlayers(gameId, query, controller.signal)
      .then((body) => {
        if (controller.signal.aborted) return;
        setPageBusy(false);
        const got = body.items ?? [];
        setItems((prev) => {
          if (filter.page <= 1) return got;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...got.filter((p) => !seen.has(p.id))];
        });
        setTotal(body.total ?? 0);
        // Only a read that put rows on screen counts as something to keep (an empty answer has nothing to protect).
        itemsFilterKey.current = got.length > 0 || filter.page > 1 ? windowKey : null;
        setAnswer({ key: windowKey, status: 'ready' });
        onItems?.(got);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPageBusy(false);
        if (itemsFilterKey.current === windowKey) setRefreshFailed(true);
        else setAnswer({ key: windowKey, status: 'error' });
      });
    return () => controller.abort();
    // onItems is a stable setter from the caller; refetch on refreshKey / retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, query, refreshKey, attempt, pageRetry]);

  return (
    <View style={common.stack}>
      {/* One control row: search and one Filters button (position, show and sort live in the sheet, like the Players screen). */}
      <View style={controlRow} testID="sim-players-controls">
        <Input
          key={`search-${focusNonce}`}
          autoFocus={focusNonce > 0}
          value={text}
          onChangeText={setText}
          placeholder="Search players or NFL teams"
          accessibilityLabel="Search players"
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
          style={{ flex: 1 }}
        />
        <FilterSheet
          groups={filterGroups}
          values={filterValues}
          showChips={false}
          testID="sim-players-filters"
          onApply={(next) => {
            dispatch({ type: 'pos', value: singleValue(filterGroups[0], next) as SimPosFilter | '' });
            const status = filterGroups.find((g) => g.id === 'status');
            if (status) dispatch({ type: 'status', value: singleValue(status, next) as SimPlayerStatusFilter });
            const sort = filterGroups.find((g) => g.id === 'sort');
            if (sort) dispatch({ type: 'sort', value: singleValue(sort, next) as SimPlayerSort });
          }}
        />
      </View>
      {state === 'loading' && items.length === 0 ? (
        <SkeletonCard rows={6} />
      ) : state === 'error' ? (
        <EmptyState
          icon="cloud-offline-outline"
          title={SIM_LOAD_ERROR.players}
          subtitle="Check your connection and try again."
          actionLabel="Try again"
          onPressAction={() => {
            setAnswer({ key: null, status: 'ready' });
            setAttempt((n) => n + 1);
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState icon="search-outline" title={emptyTitle} subtitle="Try a different search or filter." />
      ) : (
        <View style={{ opacity: state === 'loading' ? 0.6 : 1 }}>
          {refreshFailed ? <RefreshFailedStrip onRetry={() => (filter.page > 1 ? setPageRetry((n) => n + 1) : setAttempt((n) => n + 1))} /> : null}
          <AppText style={common.muted} accessibilityLiveRegion="polite" announce={false}>
            {total} player{total === 1 ? '' : 's'}
            {filterSummary ? `, ${filterSummary}` : ''}
          </AppText>
          {rows.shown.map((player) => (
            <SimDraftRow
              key={player.id}
              suppressBadges={suppressed}
              player={player}
              week={week}
              onOpen={onOpen}
              tags={simPlayerTags(player)}
              actions={actions ? actions(player) : null}
            />
          ))}
          {rows.remaining > 0 || Math.ceil(items.length / SIM_PAGE_SIZE) < simPageCount(total, SIM_PAGE_SIZE) ? (
            <Pressable
              disabled={pageBusy}
              onPress={() => {
                const step = simShowMoreStep({ loaded: items.length, remaining: rows.remaining, page: filter.page, total, busy: pageBusy });
                if (step.page !== null) dispatch({ type: 'page', value: step.page });
                if (step.retry) setPageRetry((n) => n + 1);
                if (step.reveal) setWin({ key: windowKey, n: visible + SIM_WINDOW_STEP });
              }}
              accessibilityRole="button"
              style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <AppText style={{ fontSize: FS.bodySm, fontWeight: '800', color: colors.accent }}>
                {pageBusy ? 'Loading' : `Show more (${Math.max(0, total - Math.min(visible, items.length))} left)`}
              </AppText>
            </Pressable>
          ) : null}
        </View>
      )}
    </View>
  );
}

/**
 * The game's player detail IS the app's shared Player Quick View: the same
 * sheet (hero tiles, news, stats, trends, bio, model) fed by an adapter that
 * maps the sim player to a quick-view identity (real Sleeper id -> real data
 * from the main API; a generated player has no real data, so the hero tiles
 * take the sim's own value and ranks), plus sim sections rendered with the
 * quick view's own section shell, tiles and weekly chart.
 */
export function SimPlayerSheet({ gameId, player, onClose, actions, startYear, seasonLabel, caps }: { /** A shared league's capabilities: a real NFL league draws no projection, grade or market value. */ caps?: Pick<SimCaps, 'projections' | 'grades' | 'real'>; /** The sim's current season, "S3 2028": names the season tile and the week-by-week header. */ seasonLabel?: string | null; gameId: string; player: SimGamePlayer; onClose: () => void; actions?: ReactNode; /** game.settings.start_year: drives the as-of cut of real data. */ startYear?: number | null }) {
  const detail = useSimPlayerDetail(gameId, player.id);
  const live = detail.data?.player ?? player;
  const real = simHeadshotId(player);
  const request = {
    player: {
      ...stubPlayer({ player_id: real ?? player.id, name: player.name, position: player.pos, team: player.team ?? null }),
      age: player.age ?? null,
      injury_status: live.status === 'out' ? 'Out' : null,
      // No numeric rating anywhere in the sim: the hero shows the letter grade tile (simSections.heroGrade), never a score ring,
      // a Value tile or an overall / position rank.
    },
    league: null,
    sourceLabel: caps?.real ? 'Real NFL league' : 'Fantasy Sim',
    // The header carries the same tags the list row showed (the one injury chip, owner / Free agent, role, block).
    tags: simHeaderTags(live),
  };
  return <PlayerQuickViewSheet request={request} onClose={onClose} remote={Boolean(real)} asOfSeason={simAsOfSeason(startYear)} simSections={simPqvSections(gameId, live, detail, actions, seasonLabel, real ? { playerId: real, asOf: simAsOfSeason(startYear) } : undefined, caps)} />;
}

interface SimPlayerDetailState {
  data: SimPlayerDetailResponse | null;
  failed: boolean;
  /** Read it again after a failure (the outlook section's "Try again"). */
  retry?: () => void;
}

function useSimPlayerDetail(gameId: string, playerId: string): SimPlayerDetailState {
  const key = `${gameId}/${playerId}`;
  const [state, setState] = useState<SimPlayerDetailState & { key: string }>({ data: null, failed: false, key: '' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState({ data: null, failed: false, key: '' });
    setAttempt((n) => n + 1);
  }, []);
  useEffect(() => {
    let cancelled = false;
    api
      .getSimGamePlayer(gameId, playerId)
      .then((body) => {
        if (!cancelled) setState({ data: body, failed: false, key });
      })
      .catch(() => {
        if (!cancelled) setState({ data: null, failed: true, key });
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, playerId, key, attempt]);
  return state.key === key ? { ...state, retry } : { data: null, failed: false };
}

/**
 * The sim-only sections of the player detail, split by tab of the shared Player Quick View: Overview, Outlook, Scouting
 * (generated rookies) and History (derived from the event log), in the quick view's own section shell, tiles and chart.
 */
export function simPqvSections(gameId: string, player: SimGamePlayer, detail: SimPlayerDetailState, actions?: ReactNode, seasonLabel?: string | null, real?: { playerId: string; asOf: number }, caps?: Pick<SimCaps, 'projections' | 'grades' | 'real'>): SimPqvSections {
  const model = caps ? simShowsProjections(caps) : true;
  return {
    overview: <SimOverviewSection player={player} detail={detail} actions={actions} seasonLabel={seasonLabel} model={model} />,
    noMarket: caps?.real === true,
    heroGrade: caps && !simShowsGrades(caps) ? undefined : <GradeTile grade={simHeroGrade(player)} />,
    outlook: <SimOutlookSection player={player} detail={detail} seasonLabel={seasonLabel} model={model} />,
    heroTiles: model ? simHeroTiles(player) : realHeroTiles(player),
    scouting: detail.data?.scouting ? <SimScoutingSections profile={detail.data.scouting} /> : undefined,
    history: <SimPlayerHistory gameId={gameId} playerId={player.id} />,
    depthChart: detail.data ? (detail.data.depth_chart ?? null) : detail.failed ? null : undefined,
    stats: (
      <>
        {real ? <SimRealHistory playerId={real.playerId} asOf={real.asOf} /> : null}
        <SimSimSeasons gameId={gameId} playerId={player.id} />
      </>
    ),
  };
}

function SimOverviewSection({ player, detail, actions, seasonLabel, model = true }: { player: SimGamePlayer; detail: SimPlayerDetailState; actions?: ReactNode; seasonLabel?: string | null; /** False in a real league: no scouting read from the model's age curve. */ model?: boolean }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(), []);
  const body = detail.data;
  const status = simPlayerStatusLabel(player);
  const ros = body?.ros ?? null;
  return (
    <View style={styles.overlay} testID="sim-player-overlay">
      <PqvSection
        title="In this game"
        right={
          <View style={common.wrapRow}>
            {status ? <SimToneBadge label={status.label} tone={status.tone} /> : null}
            {player.owner ? <SimToneBadge label={simOwnerLabel(player.owner)} tone={simOwnerTone(player.owner)} /> : null}
            {simRoleBadge(player) ? <SimToneBadge label={simRoleBadge(player)!.label} tone={simRoleBadge(player)!.tone} /> : null}
          </View>
        }
      >
        <View style={styles.tileGrid}>
          {ros ? <MetricCard label="Rest of season" value={`${simFmtPts(ros.mean)} ppg`} note={`${simFmtPts(ros.floor)}-${simFmtPts(ros.ceiling)}`} /> : null}
          <MetricCard
            label={seasonLabel || "This season"}
            value={simFmtPts(player.season_points ?? 0)}
            note={`${player.games ?? 0} games${player.ppg != null ? ` · ${simFmtPts(player.ppg)} ppg` : ''}`}
          />
        </View>
        {simIfStartsHint(player) ? <AppText style={common.muted} testID="sim-if-starts">{simIfStartsHint(player)}</AppText> : null}
        {actions ? <View style={common.wrapRow}>{actions}</View> : null}
      </PqvSection>
      {(body?.player?.attributes ?? []).length > 0 ? (
        <PqvSection title="Attributes">
          <View style={common.stack} testID="sim-attributes">
            {(body?.player?.attributes ?? []).map((a) => (
              <GradeBar key={a.key} attribute={a} />
            ))}
          </View>
          <AppText style={common.muted}>From usage and history. Graded on their own: they do not add up to the overall grade.</AppText>
        </PqvSection>
      ) : null}
      {(body?.news ?? []).length > 0 ? (
        <PqvSection title="Game news">
          <View style={common.stack}>
            {body!.news!.map((n, i) => (
              <View key={i} style={common.row}>
                <ReviewGlyphChip glyph="stats" tone="accent" size={22} />
                <AppText style={[common.body, common.grow]}>
                  <AppText style={[common.muted, { color: colors.accent, fontWeight: '700' }]}>Week {n.week} · </AppText>
                  {n.text}
                </AppText>
              </View>
            ))}
          </View>
        </PqvSection>
      ) : null}
      {model && body && !body.scouting ? <SimProfileSection player={player} /> : null}
    </View>
  );
}

function SimProfileSection({ player }: { player: SimGamePlayer }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(), []);
  const read = simProfileRead(player);
  return (
    <View style={styles.overlay} testID="sim-profile-read">
      <PqvSection
        title="Scouting read"
        right={
          <View style={common.wrapRow}>
            {read.phase ? <SimToneBadge label={read.phase.label} tone={read.phase.tone} /> : null}
            {read.chips.map((c) => <SimToneBadge key={c.key} label={c.label} tone="muted" />)}
          </View>
        }
      >
        <View style={styles.tileGrid}>
          {read.tiles.map((t) => <MetricCard key={t.label} label={t.label} value={t.value} note={t.note} />)}
        </View>
        <View style={common.stack}>
          {read.lines.map((line) => <AppText key={line} style={common.body}>{line}</AppText>)}
        </View>
      </PqvSection>
    </View>
  );
}

function SimOutlookSection({ player, detail, seasonLabel, model = true }: { player: SimGamePlayer; detail: SimPlayerDetailState; seasonLabel?: string | null; model?: boolean }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(), []);
  const body = detail.data;
  if (detail.failed) return <EmptyState icon="alert-circle-outline" title={SIM_LOAD_ERROR.outlook} subtitle="Check your connection and try again." actionLabel={detail.retry ? 'Try again' : undefined} onPressAction={detail.retry} />;
  if (!body) return <SkeletonCard rows={2} />;
  const ros = body.ros ?? null;
  const series = simWeeklySeries(body);
  const band = series.projection;
  const actual = series.weeks;
  const availability = ros ? simAvailabilityLine(ros) : null;
  if (!(actual.length > 0 || band || ros)) return <EmptyState icon="trending-up-outline" title={model ? 'No outlook yet' : 'No games yet'} subtitle={model ? 'Projections appear once the season starts.' : 'His points by week appear after his games are final.'} />;
  const tiles = simOutlookTiles(ros);
  return (
    <View style={styles.overlay}>
      <PqvSection title={`Week by Week · ${seasonLabel || "This sim season"}`}>
        {tiles.length > 0 ? (
          <View style={styles.tileGrid}>
            {tiles.map((t) => <MetricCard key={t.label} label={t.label} value={t.value} note={t.note} />)}
          </View>
        ) : null}
        {actual.length > 0 || band ? (
          <WeeklyPointsChart weeks={series.weeks} projection={series.projection} pointsLabel="pts" byeWeeks={series.byeWeeks} injuredWeeks={series.injuredWeeks} />
        ) : null}
        {ros ? (
          <AppText style={common.small} testID="sim-ros-line">
            <AppText style={common.bodyStrong}>{simRosLine(ros)}</AppText>
            {availability ? ` · ${availability}` : ''}
          </AppText>
        ) : null}
      </PqvSection>
    </View>
  );
}

const controlRow = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: spacing.md };

function createStyles() {
  return StyleSheet.create({
    overlay: { gap: spacing.md, paddingTop: spacing.sm },
    tileGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  });
}
