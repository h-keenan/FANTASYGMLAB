"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";

import { simAsOfSeason } from "@/lib/simAsOf";
import { PlayerQuickView, StatGroup, type SimPqvSections } from "@/components/PlayerQuickView";
import { GradeBar, GradeTile } from "@/components/ui/LetterGrade";
import { SimRealHistory } from "@/components/SimRealHistory";
import { SimSimSeasons } from "@/components/SimSimSeasons";
import { SimPlayerHistory } from "@/components/SimPlayerHistory";
import { SimScoutingSections } from "@/components/SimScoutingSections";
import { WeeklyPointsPanel } from "@/components/WeeklyPointsChartLazy";
import type { PlayerQuickViewIdentity } from "@/context/PlayerQuickViewContext";
import { EmptyState } from "@/components/EmptyState";
import { ListEmpty, ListSummary, ListToolbar, ShowMoreButton } from "@/components/ui/ListControls";
import { ReviewGlyphChip } from "@/components/ReviewGlyphChip";
import { SimDraftRow } from "@/components/SimDraftBoard";
import { subscribeSimPlayerSearchFocus, takeSimPlayerSearchFocus } from "@/lib/simSearchFocus";
import { SimToneBadge, useSimDebounced, useSimWide } from "@/components/SimGameParts";
import { SkeletonRows } from "@/components/Skeleton";
import { api } from "@/lib/api";
import { SIM_WINDOW_STEP, simWindow } from "@/lib/simLayout";
import { simSuppressedBadges } from "@/lib/simDraft";
import { simShowsGrades, simShowsProjections, type SimCaps } from "@/lib/simSource";
import { realHeroTiles } from "@/lib/simReal";
import { simWeeklySeries, simAvailabilityLine, simHeaderTags, simHeroGrade, simHeroTiles, simOutlookTiles, simProfileRead, simRosLine } from "@/lib/simPlayerSheet";
import { simAdviceSentence } from "@/lib/playerQuickTop";
import { PLAYER_SEARCH_DEBOUNCE_MS } from "@/lib/leaguePlayerSearch";
import {
  SIM_PAGE_SIZE,
  SIM_POSITIONS,
  SIM_SORT_OPTIONS,
  simStatusOptions,
  simDefaultFilter,
  simFilterGroups,
  simFilterValues,
  simFilterQuery,
  simFilterReducer,
  simFmtPts,
  simHeadshotId,
  simInjuryStatus,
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
} from "@/lib/simGame";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { singleValue } from "@/lib/filterSheet";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";

/**
 * Searchable, filterable, sortable table of every player in the game: owner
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
  showStatusFilter = true,
  onItems,
  emptyTitle = "No players match",
  week = 0,
  blockEnabled = false,
  sorts = SIM_SORT_OPTIONS,
  positions = SIM_POSITIONS.map((pos) => ({ label: pos as string, value: pos as SimPosFilter })),
}: {
  gameId: string;
  /** Current game week, to flag a bye that is close. */
  week?: number;
  /** The game has a trade block: adds the "On the block" status filter. */
  blockEnabled?: boolean;
  /** The sort choices (simSortOptionsFor): a real league has no projection, grade or ADP to sort by. */
  sorts?: { value: SimPlayerSort; label: string }[];
  /** Filter pills after "All" (simFilterPositionsFor). */
  positions?: { label: string; value: SimPosFilter }[];
  /** Lock the status filter (the draft board is always free agents). */
  fixedStatus?: SimPlayerStatusFilter;
  initial?: Partial<SimPlayerFilter>;
  actions?: (player: SimGamePlayer) => ReactNode;
  onOpen: (player: SimGamePlayer) => void;
  /** Bump to refetch after a pick / add / trade. */
  refreshKey?: number;
  showStatusFilter?: boolean;
  onItems?: (items: SimGamePlayer[]) => void;
  emptyTitle?: string;
}) {
  const [filter, dispatch] = useReducer(simFilterReducer, simDefaultFilter({ status: fixedStatus ?? "", ...initial }));
  const [text, setText] = useState(filter.q);
  const debouncedText = useSimDebounced(text, PLAYER_SEARCH_DEBOUNCE_MS);
  const [items, setItems] = useState<SimGamePlayer[]>([]);
  const [total, setTotal] = useState(0);
  // The last answer and the filter it was for: when the filter moves on, the rows (or error) on screen belong to the old one, so
  // the list shows as loading again until the new answer lands, never the old filter's result at full strength.
  const [answer, setAnswer] = useState<{ key: string | null; status: "ready" | "error" }>({ key: null, status: "ready" });
  const [attempt, setAttempt] = useState(0);
  // A later page is being read ("Show more" waits for it), and a bump that asks for the same page again after it failed.
  const [pageBusy, setPageBusy] = useState(false);
  const [pageRetry, setPageRetry] = useState(0);
  // A failed re-read or "Show more" keeps the rows on screen with a Retry strip (lib/loadState.ts); only a failed read for a
  // filter that has no rows of its own yet is an error, so another filter's rows are never shown as this one's.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const itemsFilterKey = useRef<string | null>(null);
  const wide = useSimWide();
  // "Search players" in the game header / menu lands here with the cursor in the box (lib/simSearchFocus.ts).
  const [focusNonce, setFocusNonce] = useState(() => (takeSimPlayerSearchFocus() ? 1 : 0));
  useEffect(() => subscribeSimPlayerSearchFocus(() => setFocusNonce((n) => n + 1)), []);
  // A new page or filter starts at the top window again (the window is keyed to the filter).
  // One "Show more" control: it reveals rows already loaded, then loads the next page and appends it.
  const windowKey = [filter.pos, filter.sort, filter.q, filter.status].join("|");
  const [win, setWin] = useState({ key: windowKey, n: SIM_WINDOW_STEP });
  const visible = win.key === windowKey ? win.n : SIM_WINDOW_STEP;
  const setVisible = (update: (n: number) => number) => setWin({ key: windowKey, n: update(visible) });

  useEffect(() => {
    dispatch({ type: "q", value: debouncedText });
  }, [debouncedText]);

  const query = useMemo(() => simFilterQuery({ ...filter, status: fixedStatus ?? filter.status }), [filter, fixedStatus]);

  const lastRefresh = useRef(`${refreshKey}|${attempt}`);
  useEffect(() => {
    const controller = new AbortController();
    const refreshed = lastRefresh.current !== `${refreshKey}|${attempt}`;
    lastRefresh.current = `${refreshKey}|${attempt}`;
    if (refreshed && filter.page > 1) {
      // A pick / add / retry: start again from the first page so the rows already shown are not stale.
      dispatch({ type: "page", value: 1 });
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
        setAnswer({ key: windowKey, status: "ready" });
        onItems?.(got);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPageBusy(false);
        if (itemsFilterKey.current === windowKey) setRefreshFailed(true);
        else setAnswer({ key: windowKey, status: "error" });
      });
    return () => controller.abort();
    // onItems is a stable setter from the caller; refetch on refreshKey / retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, query, refreshKey, attempt, pageRetry]);

  const filterGroups = useMemo(
    () => simFilterGroups({ positions, sorts, statuses: showStatusFilter && !fixedStatus ? simStatusOptions(blockEnabled) : null, defaultSort: initial?.sort ?? "projection" }),
    [positions, sorts, showStatusFilter, fixedStatus, blockEnabled, initial?.sort],
  );
  const filterValues = useMemo(() => simFilterValues(filterGroups, filter), [filterGroups, filter]);
  // Position is the pill row and sort is the count line; the sheet is only the Show (status) group, when the page has one.
  const sheetGroups = useMemo(() => filterGroups.filter((group) => group.id === "status"), [filterGroups]);
  const filtersOn = (filter.pos ? 1 : 0) + (filter.status && !fixedStatus ? 1 : 0);
  const state: "loading" | "ready" | "error" = answer.key !== windowKey ? "loading" : answer.status;
  const suppressed = simSuppressedBadges(items);
  const rows = simWindow(items, wide ? items.length : visible);
  return (
    <section className="flex flex-col gap-3" aria-label="Players">
      {/* Search with the round Filters button (Show, only when the page has it), the one position control, then the count and sort line. */}
      <ListToolbar
        search={{ value: text, onChange: setText, label: "Search players or NFL teams", autoFocus: focusNonce > 0, focusKey: `search-${focusNonce}` }}
        filters={sheetGroups.length > 0 ? { groups: sheetGroups, values: filterValues, testId: "sim-players-filters", onApply: (next) => dispatch({ type: "status", value: singleValue(sheetGroups[0], next) as SimPlayerStatusFilter }) } : undefined}
        position={{ ariaLabel: "Position filter", options: [{ label: "All", value: "" }, ...positions], active: filter.pos, onChange: (value) => dispatch({ type: "pos", value: value as SimPosFilter | "" }) }}
        testId="sim-players-controls"
      />
      {state === "loading" && items.length === 0 ? (
        <SkeletonRows count={6} />
      ) : state === "error" ? (
        <EmptyState
          title={SIM_LOAD_ERROR.players}
          subtitle="Check your connection and try again."
          actionLabel="Try again"
          onAction={() => { setAnswer({ key: null, status: "ready" }); setAttempt((n) => n + 1); }}
        />
      ) : items.length === 0 ? (
        filter.q.trim() || filtersOn > 0 ? (
          <ListEmpty
            query={filter.q}
            position={filter.pos}
            filtersOn={filtersOn}
            onClearSearch={() => setText("")}
            onClearFilters={() => {
              dispatch({ type: "pos", value: "" });
              if (!fixedStatus) dispatch({ type: "status", value: "" });
            }}
          />
        ) : (
          <EmptyState title={emptyTitle} subtitle="Nothing to show yet." />
        )
      ) : (
        <div className="flex flex-col" style={{ opacity: state === "loading" ? 0.6 : 1 }}>
          {refreshFailed ? <RefreshFailedStrip onRetry={() => (filter.page > 1 ? setPageRetry((n) => n + 1) : setAttempt((n) => n + 1))} /> : null}
          <ListSummary<SimPlayerSort>
            count={total}
            position={filter.pos}
            sort={sorts.length > 1 ? { value: filter.sort, options: sorts, onChange: (value) => dispatch({ type: "sort", value }), label: "Sort players" } : undefined}
          />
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
            <ShowMoreButton
              pageSize={SIM_WINDOW_STEP}
              remaining={Math.max(0, total - Math.min(wide ? items.length : visible, items.length))}
              busy={pageBusy}
              onShowMore={() => {
                const step = simShowMoreStep({ loaded: items.length, remaining: rows.remaining, page: filter.page, total, busy: pageBusy });
                if (step.page !== null) dispatch({ type: "page", value: step.page });
                if (step.retry) setPageRetry((n) => n + 1);
                if (step.reveal) setVisible((n) => n + SIM_WINDOW_STEP);
              }}
            />
          ) : null}
        </div>
      )}
    </section>
  );
}

/**
 * The game's player detail IS the main app's Player Quick View: the shared
 * PlayerQuickView (hero tiles, news, stats, trends, bio, model) fed by an
 * adapter that maps the sim player to a quick-view identity (real Sleeper id
 * -> real data from the main API; a generated player has no real data, so the
 * hero tiles take the sim's own value and ranks), plus sim sections rendered
 * with the quick view's own section classes and its own weekly chart: this
 * sim season's actual points, the rest-of-season band when it truly varies by
 * week, and a one-line summary when it does not.
 */
export function SimPlayerSheet({ gameId, player, onClose, actions, startYear, seasonLabel, caps }: { /** A shared league's capabilities: a real NFL league draws no projection, grade or market value. */ caps?: Pick<SimCaps, "projections" | "grades" | "real">; /** The sim's current season, "S3 2028": names the season tile and the week-by-week header. */ seasonLabel?: string | null; gameId: string; player: SimGamePlayer; onClose: () => void; actions?: ReactNode; /** game.settings.start_year: drives the as-of cut of real data. */ startYear?: number | null }) {
  const detail = useSimPlayerDetail(gameId, player.id);
  const live = detail.data?.player ?? player;
  const real = simHeadshotId(player);
  const identity: PlayerQuickViewIdentity = {
    player_id: real ?? player.id,
    name: player.name,
    position: player.pos,
    team: player.team ?? null,
    age: player.age ?? null,
    injury_status: simInjuryStatus(live),
    sourceLabel: caps?.real ? "Real NFL league" : "Fantasy Sim",
    // The header carries the same tags the list row showed (the one injury chip, owner / Free agent, role, block).
    tags: simHeaderTags(live),
    // No numeric rating anywhere in the sim: the hero shows the letter grade tile (simSections.heroGrade), never a score ring,
    // a Value tile or an overall / position rank.
  };
  return <PlayerQuickView identity={identity} onClose={onClose} remote={Boolean(real)} asOfSeason={simAsOfSeason(startYear)} simSections={simPqvSections(gameId, live, detail, actions, seasonLabel, real ? { playerId: real, asOf: simAsOfSeason(startYear) } : undefined, caps)} />;
}

interface SimPlayerDetailState {
  data: SimPlayerDetailResponse | null;
  failed: boolean;
  /** Read it again after a failure (the outlook section's "Try again"). */
  retry?: () => void;
}

function useSimPlayerDetail(gameId: string, playerId: string): SimPlayerDetailState {
  const [state, setState] = useState<SimPlayerDetailState & { key: string }>({ data: null, failed: false, key: "" });
  const key = `${gameId}/${playerId}`;
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setState({ data: null, failed: false, key: "" });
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
 * The sim-only sections of the player detail, split by tab of the shared Player Quick View: Overview (this week, rest of
 * season, owner, actions, game news), Outlook (this sim season's points and the rest-of-season band), Scouting
 * (generated rookies) and History (draft slot, moves, seasons; derived from the event log). Same section shell
 * (`pqv-stat-season`), same stat tiles (`StatGroup`) and the same weekly chart the real Player Quick View uses.
 */
export function simPqvSections(gameId: string, player: SimGamePlayer, detail: SimPlayerDetailState, actions?: ReactNode, seasonLabel?: string | null, real?: { playerId: string; asOf: number }, caps?: Pick<SimCaps, "projections" | "grades" | "real">): SimPqvSections {
  const model = caps ? simShowsProjections(caps) : true;
  return {
    overview: <SimOverviewSection player={player} detail={detail} seasonLabel={seasonLabel} model={model} />,
    noMarket: caps?.real === true,
    advice: model ? simAdviceSentence(player) : null,
    actions,
    heroGrade: caps && !simShowsGrades(caps) ? undefined : <GradeTile grade={simHeroGrade(player)} />,
    outlook: <SimOutlookSection player={player} detail={detail} seasonLabel={seasonLabel} model={model} />,
    heroTiles: model ? simHeroTiles(player, detail.data?.ros ?? null) : realHeroTiles(player),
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

function SimOverviewSection({ player, detail, seasonLabel, model = true }: { player: SimGamePlayer; detail: SimPlayerDetailState; seasonLabel?: string | null; /** False in a real league: no scouting read from the model's age curve. */ model?: boolean }) {
  const body = detail.data;
  const status = simPlayerStatusLabel(player);
  const ros = body?.ros ?? null;
  const tiles = [
    // "This week", rest of season, ADP and the grade live in the sheet header (numbers row + grade ring); not repeated here. A real league has no projection, so its rest-of-season tile stays.
    ros && !model
      ? { label: "Rest of season", value: `${simFmtPts(ros.mean)} ppg`, note: `${simFmtPts(ros.floor)}-${simFmtPts(ros.ceiling)}`, percentile: null }
      : null,
    { label: seasonLabel || "This season", value: simFmtPts(player.season_points ?? 0), note: `${player.games ?? 0} games${player.ppg != null ? ` · ${simFmtPts(player.ppg)} ppg` : ""}`, percentile: null },
  ].filter((t): t is { label: string; value: string; note: string; percentile: null } => t != null);

  return (
    <div className="flex flex-col gap-3 pt-2" data-testid="sim-player-overlay">
      <section className="pqv-stat-season" data-testid="sim-in-game">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3>In this game</h3>
          <span className="flex items-center gap-1 mb-2">
            {status ? <SimToneBadge label={status.label} tone={status.tone} /> : null}
            {player.owner ? <SimToneBadge label={simOwnerLabel(player.owner)} tone={simOwnerTone(player.owner)} /> : null}
            {simRoleBadge(player) ? <SimToneBadge label={simRoleBadge(player)!.label} tone={simRoleBadge(player)!.tone} /> : null}
          </span>
        </div>
        <StatGroup title="In this game" items={tiles} hideTitle />
        {simIfStartsHint(player) ? (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="sim-if-starts">{simIfStartsHint(player)}</span>
        ) : null}
      </section>
      {(body?.player?.attributes ?? []).length > 0 ? (
        <section className="pqv-stat-season" data-testid="sim-attributes">
          <h3>Attributes</h3>
          <div className="flex flex-col gap-2">
            {(body?.player?.attributes ?? []).map((a) => (
              <GradeBar key={a.key} attribute={a} />
            ))}
          </div>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            From usage and history. Graded on their own: they do not add up to the overall grade.
          </span>
        </section>
      ) : null}
      {(body?.news ?? []).length > 0 ? (
        <section className="pqv-stat-season">
          <h3>Game news</h3>
          <ul className="flex flex-col gap-1.5">
            {body!.news!.map((n, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <ReviewGlyphChip glyph="stats" tone="accent" size={22} />
                <span className="min-w-0 flex-1">
                  <span className="text-xs font-bold" style={{ color: "var(--color-accent)" }}>Week {n.week} · </span>
                  {n.text}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {model && body && !body.scouting ? <SimProfileSection player={player} /> : null}
    </div>
  );
}

function SimProfileSection({ player }: { player: SimGamePlayer }) {
  const read = simProfileRead(player);
  return (
    <section className="pqv-stat-season" data-testid="sim-profile-read">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3>Scouting read</h3>
        <span className="flex items-center gap-1 mb-2">
          {read.phase ? <SimToneBadge label={read.phase.label} tone={read.phase.tone} /> : null}
          {read.chips.map((c) => <SimToneBadge key={c.key} label={c.label} tone="muted" />)}
        </span>
      </div>
      <StatGroup title="Scouting read" items={read.tiles} hideTitle />
      <ul className="flex flex-col gap-1.5 pt-2">
        {read.lines.map((line) => (
          <li key={line} className="text-sm" style={{ color: "var(--color-text-secondary)" }}>{line}</li>
        ))}
      </ul>
    </section>
  );
}

function SimOutlookSection({ player, detail, seasonLabel, model = true }: { player: SimGamePlayer; detail: SimPlayerDetailState; seasonLabel?: string | null; model?: boolean }) {
  const body = detail.data;
  if (detail.failed) return <EmptyState title={SIM_LOAD_ERROR.outlook} subtitle="Check your connection and try again." actionLabel={detail.retry ? "Try again" : undefined} onAction={detail.retry} />;
  if (!body) return <SkeletonRows count={2} />;
  const ros = body.ros ?? null;
  const series = simWeeklySeries(body);
  const band = series.projection;
  const actual = series.weeks;
  const availability = ros ? simAvailabilityLine(ros) : null;
  if (!(actual.length > 0 || band || ros)) return <EmptyState title={model ? "No outlook yet" : "No games yet"} subtitle={model ? "Projections appear once the season starts." : "His points by week appear after his games are final."} />;
  const tiles = simOutlookTiles(ros);
  return (
    <section className="pqv-stat-season" data-testid="sim-weekly">
      <h3>Week by Week · {seasonLabel || "This sim season"}</h3>
      {tiles.length > 0 ? <StatGroup title="Rest of season" items={tiles} hideTitle /> : null}
      {actual.length > 0 || band ? (
        <WeeklyPointsPanel name={player.name} weeks={series.weeks} season={0} projection={series.projection} pointsLabel="pts" byeWeeks={series.byeWeeks} injuredWeeks={series.injuredWeeks} />
      ) : null}
      {ros ? (
        <p className="pqv-status-text" data-testid="sim-ros-line">
          <strong>{simRosLine(ros)}</strong>
          {availability ? <> &middot; {availability}</> : null}
        </p>
      ) : null}
    </section>
  );
}
