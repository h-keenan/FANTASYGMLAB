"use client";

import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/EmptyState";
import { Input, Select } from "@/components/Input";
import { PillRow } from "@/components/PillRow";
import { SimDraftGlyph } from "@/components/SimDraftGlyphs";
import { SimPlayerLine, useSimDebounced, useSimWide } from "@/components/SimGameParts";
import { SkeletonRows } from "@/components/Skeleton";
import { api } from "@/lib/api";
import { PLAYER_SEARCH_DEBOUNCE_MS } from "@/lib/leaguePlayerSearch";
import type { BadgeKind } from "@/lib/playerBadges";
import type { PlayerListTag } from "@/lib/playerListRow";
import { SIM_DRAFT_SORTS, simSuppressedBadges } from "@/lib/simDraft";
import { SIM_WINDOW_STEP, simWindow } from "@/lib/simLayout";
import {
  SIM_PAGE_SIZE,
  simDefaultFilter,
  simFilterQuery,
  simFilterReducer,
  simPageCount,
  simShowMoreStep,
  simPlayerIsGenerated,
  type SimGamePlayer,
  type SimPlayerSort,
  type SimPosFilter,
} from "@/lib/simGame";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";
import { Icon } from "@/components/ui/Icon";

/**
 * One sim player-list row: a thin mapping from a sim player onto the shared
 * PlayerListRow (docs/player-card.md, `list` variant). Draft Players/Board,
 * the rookie draft and the Players / Waivers tabs all render through it.
 * Bye is always shown (simDraftMeta), an injury is a chip + dot (never a
 * dimmed row), and every number is a labeled pill (simListStats).
 */
export function SimDraftRow({
  player,
  onOpen,
  actions,
  onGeneratedInfo,
  week = 0,
  drafted = false,
  tags,
  suppressBadges,
  extra,
  chipsExtra,
}: {
  player: SimGamePlayer;
  onOpen?: (player: SimGamePlayer) => void;
  actions?: ReactNode;
  /** Opens the generated-class notice; shows a tiny "sim" dot on simulated rookies. */
  onGeneratedInfo?: () => void;
  /** Current game week (0 while drafting): decides which byes count as "soon". */
  week?: number;
  /** Optimistic: this player was just picked; the row flashes and slides out while the server confirms. */
  drafted?: boolean;
  /** Page-specific tags (at most two shown plus "+N"). */
  tags?: PlayerListTag[];
  /** Badge kinds true for the whole list (simSuppressedBadges), so they are not drawn on each row. */
  suppressBadges?: BadgeKind[];
  extra?: ReactNode;
  /** Small inline controls at the end of the chips line (a Queue toggle). */
  chipsExtra?: ReactNode;
}) {
  const info = onGeneratedInfo && simPlayerIsGenerated(player) ? onGeneratedInfo : undefined;
  return (
    <div className={drafted ? "sim-row-drafted" : undefined} data-drafted={drafted ? "true" : undefined}>
      <SimPlayerLine
        testId="draft-row"
        player={player}
        week={week}
        tags={tags}
        suppressBadges={suppressBadges}
        extra={extra}
        onOpen={onOpen}
        trailing={
          drafted ? (
            <span className="shrink-0 pr-1 text-xs font-extrabold" style={{ color: "var(--color-accent)" }} role="status">Drafted{" "}<Icon name="check" size="sm" /></span>
          ) : (
            actions
          )
        }
        expandedExtra={
          <>
            {chipsExtra}
            {info ? (
              <button type="button" onClick={info} className="relative inline-flex items-center gap-1 text-xs font-bold after:absolute after:inset-x-0 after:-inset-y-2 after:content-['']" style={{ color: "var(--color-accent)", minHeight: 28 }} aria-label="About simulated players">
                <Icon name="info" size="sm" /> Simulated player
              </button>
            ) : null}
          </>
        }
      />
    </div>
  );
}

/**
 * The draft board: search, shared PillRow position + sort strips and a list of
 * SimDraftRow. Server-side paging/filtering through GET /players with the
 * status fixed to free agents (a draft pool), same contract as SimPlayerBrowser.
 */
export function SimDraftBoard({
  gameId,
  positions,
  onOpen,
  actions,
  chipsExtra,
  refreshKey = 0,
  onItems,
  week = 0,
  draftedIds,
  load,
  hideIds,
  showSort = true,
}: {
  gameId: string;
  /** Where the players come from when it is not a solo game: a league's draft room reads its own best available. Same answer shape. */
  load?: (query: string, signal: AbortSignal) => Promise<{ items?: SimGamePlayer[]; total?: number }>;
  /** Players taken since the list was read: left out at once, before the next read. */
  hideIds?: ReadonlySet<string>;
  /** A league draft has one order (best first), so it hides the sort. */
  showSort?: boolean;
  /** Filter pills after "All" (simFilterPositionsFor): positions plus FLEX / SUPERFLEX. */
  positions: { label: string; value: SimPosFilter }[];
  week?: number;
  /** Players picked optimistically and still awaiting the server. */
  draftedIds?: string[];
  onOpen: (player: SimGamePlayer) => void;
  actions?: (player: SimGamePlayer) => ReactNode;
  chipsExtra?: (player: SimGamePlayer) => ReactNode;
  refreshKey?: number;
  onItems?: (items: SimGamePlayer[]) => void;
}) {
  const [filter, dispatch] = useReducer(simFilterReducer, simDefaultFilter({ status: "available", sort: "adp" }));
  const [text, setText] = useState("");
  const debounced = useSimDebounced(text, PLAYER_SEARCH_DEBOUNCE_MS);
  const [items, setItems] = useState<SimGamePlayer[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  // A later page is being read ("Show more" waits for it), and a bump that asks for the same page again after it failed.
  const [pageBusy, setPageBusy] = useState(false);
  const [pageRetry, setPageRetry] = useState(0);
  // A failed re-read or "Show more" keeps the rows on screen with a Retry strip (lib/loadState.ts); only a failed read for a
  // filter that has no rows of its own yet is an error, so another filter's rows are never shown as this one's.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const itemsFilterKey = useRef<string | null>(null);
  const wide = useSimWide();
  // A new page or filter starts at the top window again (the window is keyed to the filter).
  // One "Show more" control: it reveals rows already loaded, then loads the next page and appends it.
  const windowKey = [filter.pos, filter.sort, filter.q, filter.status].join("|");
  const [win, setWin] = useState({ key: windowKey, n: SIM_WINDOW_STEP });
  const visible = win.key === windowKey ? win.n : SIM_WINDOW_STEP;
  const setVisible = (update: (n: number) => number) => setWin({ key: windowKey, n: update(visible) });

  useEffect(() => {
    dispatch({ type: "q", value: debounced });
  }, [debounced]);

  const query = useMemo(() => simFilterQuery({ ...filter, status: "available" }), [filter]);

  // A new filter, sort, search or page shows the loading state (the old rows dim) instead of sitting there as if it had answered.
  const lastQuery = useRef(query);
  const lastRefresh = useRef(`${refreshKey}|${attempt}`);
  useEffect(() => {
    const controller = new AbortController();
    const changed = lastQuery.current !== query;
    lastQuery.current = query;
    if (changed) setState("loading");
    const refreshed = lastRefresh.current !== `${refreshKey}|${attempt}`;
    lastRefresh.current = `${refreshKey}|${attempt}`;
    if (refreshed && filter.page > 1) {
      // A pick / add / retry: start again from the first page so the rows already shown are not stale.
      dispatch({ type: "page", value: 1 });
      return undefined;
    }
    setRefreshFailed(false);
    setPageBusy(filter.page > 1);
    (load ? load(query, controller.signal) : api.getSimGamePlayers(gameId, query, controller.signal))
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
        setState("ready");
        onItems?.(got);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPageBusy(false);
        if (itemsFilterKey.current === windowKey) {
          setRefreshFailed(true);
          setState("ready");
        } else setState("error");
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, query, refreshKey, attempt, pageRetry]);

  const shownItems = hideIds && hideIds.size ? items.filter((p) => !hideIds.has(p.id)) : items;
  const suppressed = simSuppressedBadges(shownItems);
  const rows = simWindow(shownItems, wide ? shownItems.length : visible);
  return (
    <section className="flex flex-col gap-3" aria-label="Players">
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: "var(--color-text-muted)" }}>
          <SimDraftGlyph name="search" />
        </span>
        <Input
          type="search"
          inputMode="search"
          placeholder="Search players or NFL teams"
          aria-label="Search players"
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="w-full"
          style={{ paddingLeft: 36 }}
        />
      </div>
      {/* One compact row: position filter and sort together (not a strip each). */}
      <div className="flex items-center gap-2" data-testid="draft-filters">
        <div className="min-w-0 flex-1">
          <PillRow
            ariaLabel="Position filter"
            variant="scroll"
            options={[{ label: "All", value: "" }, ...positions]}
            active={filter.pos}
            onSelect={(value) => dispatch({ type: "pos", value: value as SimPosFilter | "" })}
          />
        </div>
        {showSort ? <Select aria-label="Sort players" value={filter.sort} onChange={(event) => dispatch({ type: "sort", value: event.target.value as SimPlayerSort })} style={{ width: "auto", flexShrink: 0 }}>
          {SIM_DRAFT_SORTS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select> : null}
      </div>
      {state === "loading" && items.length === 0 ? (
        <SkeletonRows count={6} />
      ) : state === "error" ? (
        <EmptyState title={SIM_LOAD_ERROR.players} subtitle="Check your connection and try again." actionLabel="Try again" onAction={() => setAttempt((n) => n + 1)} />
      ) : items.length === 0 ? (
        <EmptyState title="No players left that match" subtitle="Try a different search or filter." />
      ) : (
        <div className="flex flex-col" style={{ opacity: state === "loading" ? 0.6 : 1 }}>
          {refreshFailed ? <RefreshFailedStrip onRetry={() => (filter.page > 1 ? setPageRetry((n) => n + 1) : setAttempt((n) => n + 1))} /> : null}
          <p className="text-xs pb-1" style={{ color: "var(--color-text-muted)" }} aria-live="polite">
            {total} player{total === 1 ? "" : "s"} left
          </p>
          {rows.shown.map((player) => (
            <SimDraftRow key={player.id} player={player} suppressBadges={suppressed} onOpen={onOpen} week={week} drafted={draftedIds?.includes(player.id)} actions={actions ? actions(player) : null} chipsExtra={chipsExtra ? chipsExtra(player) : undefined} />
          ))}
          {rows.remaining > 0 || Math.ceil(items.length / SIM_PAGE_SIZE) < simPageCount(total, SIM_PAGE_SIZE) ? (
            <button
              type="button"
              className="tap-link self-center text-sm font-bold"
              style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }}
              disabled={pageBusy}
              onClick={() => {
                const step = simShowMoreStep({ loaded: items.length, remaining: rows.remaining, page: filter.page, total, busy: pageBusy });
                if (step.page !== null) dispatch({ type: "page", value: step.page });
                if (step.retry) setPageRetry((n) => n + 1);
                if (step.reveal) setVisible((n) => n + SIM_WINDOW_STEP);
              }}
            >
              {pageBusy ? "Loading" : `Show more (${Math.max(0, total - Math.min(wide ? items.length : visible, items.length))} left)`}
            </button>
          ) : null}
        </div>
      )}
    </section>
  );
}
