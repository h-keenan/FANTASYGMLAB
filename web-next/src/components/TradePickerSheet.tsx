"use client";

import { PlayerName } from "@/components/PlayerName";
import { useEffect, useId, useMemo, useReducer, useRef, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/Button";
import { PickRow } from "@/components/PickRow";
import { PillRow } from "@/components/PillRow";
import { PlayerIdentity } from "@/components/PlayerRow";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SheetHandle } from "@/components/SheetHandle";
import { ValueStat } from "@/components/ValueStat";
import { OverlayBack } from "@/components/OverlayBack";
import { useOverlay } from "@/lib/useOverlay";
import { useSheetDragDismiss } from "@/lib/useSheetDragDismiss";
import {
  SHEET_CONDITIONS,
  activeFilterCount,
  applyLabel,
  filterSheetItems,
  filterSummary,
  filtersEmpty,
  groupSheetItems,
  initialSheetState,
  positionsFor,
  selectedItems,
  sheetReducer,
  summarizeItems,
  type SheetCondition,
  type SheetFilters,
  type SheetItem,
} from "@/lib/tradeSheetPicker";
import { SheetHeader } from "@/components/ui/SheetChrome";
import { Icon } from "@/components/ui/Icon";
import { SkeletonText } from "@/components/Skeleton";
import { ExpandingSearch } from "@/components/ui/ExpandingSearch";
import { FilterTrigger, RemovableChips } from "@/components/ui/FilterSheet";
import { ListEmpty, ListSummary } from "@/components/ui/ListControls";

/** Header / summary dot colour for a side: the user's own "danger" (You send) side is the shared neutral grey (never red), a "success" (You get) side stays green. */
function sideDotColor(tone: "danger" | "success" | "neutral"): string {
  return tone === "danger" ? "var(--color-text-muted)" : tone === "success" ? "var(--color-success)" : "var(--color-accent)";
}

/**
 * The shared trade piece picker. Tapping a side of a trade (You send / You get,
 * or one team of a multi-team trade) opens this as a bottom sheet on phones and
 * a centered dialog on desktop: a Players | Picks control, a search box, one
 * Filters button (position + condition chips, committed with Apply), the
 * selection as removable chips, 44px+ rows you tap to toggle, and a sticky
 * "Add N to trade" button. The player card (PQV) opens from the info button,
 * never from the row. Used by the Trade Analyzer, the multi-team builder and
 * the Fantasy Sim trade builder; logic lives in lib/tradeSheetPicker.ts.
 *
 * Mount it while it is open: it starts from `initialSelected` and hands the
 * whole selection back through `onApply`. Closing any other way discards.
 */
export function TradePickerSheet<T = unknown>({
  title,
  subtitle,
  tone,
  items,
  initialSelected,
  max,
  onApply,
  onClose,
  onInfo,
  onSearch,
  mode = "multi",
  initialFilters,
  renderPlayerRow,
  flexFilter = false,
  valueLabel,
  searching = false,
  searchFailed = false,
  onRetrySearch,
}: {
  title: string;
  subtitle?: string;
  tone: "danger" | "success" | "neutral";
  items: SheetItem<T>[];
  initialSelected: string[];
  max?: number;
  onApply: (keys: string[]) => void;
  onClose: () => void;
  /** Opens the player card; rows never do. Omit to hide the info button. */
  onInfo?: (item: SheetItem<T>) => void;
  /** Called as the search text changes, so a caller can fetch matches outside its loaded window. */
  onSearch?: (query: string) => void;
  /** "single" is a pick-one flow (Player Compare): tapping a row chooses it and closes, no chips or footer. */
  mode?: "multi" | "single";
  /** Caption for the value number on rows (default "Value"). Fantasy Sim passes "Trade value". */
  valueLabel?: string;
  /** Filters already in effect when the sheet opens (e.g. the same position as the player being compared). */
  initialFilters?: SheetFilters;
  /**
   * Render player rows with the caller's own row (Fantasy Sim: the shared PlayerListRow, tap the body for the
   * quick view, a checkbox as its action). Picks keep the built-in row, and the info button is not drawn.
   */
  renderPlayerRow?: (item: SheetItem<T>, control: { on: boolean; blocked: boolean; toggle: () => void }) => ReactNode;
  /** Offer a FLEX chip (RB / WR / TE) in the position filter. */
  flexFilter?: boolean;
  /** The caller's server search for the typed text is still running: an empty list says "Searching" instead of "No matching". */
  searching?: boolean;
  /** The caller's server search failed: an empty list says so instead of claiming nothing matches. */
  searchFailed?: boolean;
  /** Reads the failed search again: the empty list then offers Try again. */
  onRetrySearch?: () => void;
}) {
  const [state, dispatch] = useReducer(sheetReducer, undefined, () => initialSheetState(initialSelected, firstTab(items, initialSelected), initialFilters));
  const titleId = useId();
  const filterPanelId = useId();
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { sheetRef, sheetStyle, backdropStyle } = useSheetDragDismiss<HTMLDivElement>({ onDismiss: onClose });
  // One pop-up at a time (lib/overlayStack.ts): a player card opened from a row replaces this picker on screen (it stays
  // mounted but hidden, so selections, filters and scroll survive) and its Back returns here.
  const overlay = useOverlay({ title, onClose });
  const filtersOpen = state.draft !== null;
  const single = mode === "single";

  const hasPicks = useMemo(() => items.some((i) => i.kind === "pick"), [items]);
  const positions = useMemo(() => positionsFor(items, flexFilter), [items, flexFilter]);
  const visible = useMemo(() => filterSheetItems(items, { tab: state.tab, query: state.query, filters: state.filters }), [items, state.tab, state.query, state.filters]);
  const chosen = useMemo(() => selectedItems(items, state.selected), [items, state.selected]);
  const summary = summarizeItems(chosen);
  const playerCount = useMemo(() => items.filter((i) => i.kind === "player").length, [items]);
  const pickCount = items.length - playerCount;
  const atMax = max != null && state.selected.length >= max;
  const filterCount = activeFilterCount(state.filters);
  const filterChips = useMemo(
    () => [
      ...state.filters.positions.map((position) => ({ key: position, label: position, groupLabel: "Position" })),
      ...state.filters.conditions.map((condition) => ({ key: condition, label: SHEET_CONDITIONS.find((o) => o.value === condition)?.label ?? condition, groupLabel: "Condition" })),
    ],
    [state.filters],
  );

  // Focus in whenever this is the visible pop-up, focus back to the trigger on close. Scroll lock is the overlay runtime's.
  const pickerVisible = !overlay.hidden;
  useEffect(() => {
    if (!pickerVisible) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    sheetRef.current?.focus({ preventScroll: true });
    return () => previousFocus?.focus?.({ preventScroll: true });
  }, [pickerVisible, sheetRef]);

  // Move focus into the filter panel when it opens and back to its button when it closes.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (filtersOpen && !wasOpen.current) panelRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    if (!filtersOpen && wasOpen.current) filterButtonRef.current?.focus({ preventScroll: true });
    wasOpen.current = filtersOpen;
  }, [filtersOpen]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (filtersOpen) dispatch({ type: "closeFilters" });
      else overlay.back();
      return;
    }
    if (event.key !== "Tab") return;
    // Focus trap: Tab cycles inside the dialog (inside the filter panel while it is open).
    const root = filtersOpen && panelRef.current ? panelRef.current : sheetRef.current;
    if (!root) return;
    const focusable = Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])')).filter((el) => !el.closest('[aria-hidden="true"]'));
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !root.contains(active) || active === sheetRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !root.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  const toneColor = sideDotColor(tone);
  const groups = state.tab === "picks" ? groupSheetItems(visible) : [{ key: "all", label: "", items: visible }];

  const dialog = (
    <div
      className="pqv-backdrop"
      data-testid="trade-picker-backdrop"
      style={backdropStyle}
      hidden={overlay.hidden}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) overlay.closeAll();
      }}
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="pqv-modal tps-modal"
        style={{ outline: "none", ...sheetStyle }}
        onKeyDown={onKeyDown}
        data-testid="trade-picker"
      >
        <SheetHandle />
        <OverlayBack overlay={overlay} />
        <SheetHeader
          titleId={titleId}
          title={title}
          subtitle={subtitle}
          leading={<span aria-hidden="true" className="mt-1.5 inline-block shrink-0" style={{ width: 8, height: 8, borderRadius: "50%", background: toneColor }} />}
          onClose={overlay.closeAll}
        />

        {!single && chosen.length > 0 ? (
          <ul className="tps-chips" aria-label="Selected">
            {chosen.map((item) => (
              <li key={item.key} className="tps-chip">
                <span className="tps-chip-name">{item.kind === "player" ? <PlayerName name={item.label} short /> : item.label}</span>
                <button type="button" aria-label={`Remove ${item.label}`} onClick={() => dispatch({ type: "remove", key: item.key })}>
                  <Icon name="close" size="sm" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}

        <div className="tps-controls">
          {hasPicks ? (
            <PillRow
              variant="fill"
              ariaLabel="Asset type"
              options={[
                { label: `Players ${playerCount}`, value: "players" },
                { label: `Picks ${pickCount}`, value: "picks" },
              ]}
              active={state.tab}
              onSelect={(value) => dispatch({ type: "tab", tab: value === "picks" ? "picks" : "players" })}
            />
          ) : null}
          <div className="flex items-center gap-2">
            <ExpandingSearch
              field
              value={state.query}
              onChange={(next) => {
                dispatch({ type: "query", query: next });
                onSearch?.(next);
              }}
              label={state.tab === "picks" ? "Search picks" : "Search players"}
              placeholder={state.tab === "picks" ? "Search picks" : "Search players"}
            />
            {state.tab === "players" ? <FilterTrigger round count={filterCount} buttonRef={filterButtonRef} expanded={filtersOpen} controls={filterPanelId} onClick={() => dispatch({ type: filtersOpen ? "closeFilters" : "openFilters" })} /> : null}
          </div>
          {state.tab === "players" ? (
            <RemovableChips
              chips={filterChips}
              onRemove={(chip) => {
                dispatch({ type: "openFilters" });
                dispatch(chip.groupLabel === "Position" ? { type: "draftPosition", position: chip.key } : { type: "draftCondition", condition: chip.key as SheetCondition });
                dispatch({ type: "applyFilters" });
              }}
              onClear={() => {
                dispatch({ type: "openFilters" });
                dispatch({ type: "clearDraft" });
                dispatch({ type: "applyFilters" });
              }}
              fallbackFocus={filterButtonRef}
            />
          ) : null}
          <ListSummary<string> count={visible.length} position={state.tab === "picks" ? "PICKS" : null} />
        </div>

        <div className="tps-body">
          <ul className="tps-list" aria-label={state.tab === "picks" ? "Picks" : "Players"} aria-hidden={filtersOpen || undefined} style={filtersOpen ? { visibility: "hidden" } : undefined}>
            {visible.length === 0 ? (
              <li className="py-6 text-center text-sm" style={{ color: "var(--color-text-muted)" }}>
                {state.tab === "players" && state.query && searching
                  ? <SkeletonText label="players" lines={2} />
                  : state.tab === "players" && state.query && searchFailed
                    ? onRetrySearch
                      ? <RefreshFailedStrip text="Couldn't search every player." onRetry={onRetrySearch} testId="picker-search-failed" />
                      : "Couldn't search every player. Try again."
                    : state.query || !filtersEmpty(state.filters)
                      ? (
                        <ListEmpty
                          query={state.query}
                          position={state.tab === "picks" ? "PICKS" : null}
                          filtersOn={filterCount}
                          onClearSearch={() => { dispatch({ type: "query", query: "" }); onSearch?.(""); }}
                          onClearFilters={() => { dispatch({ type: "openFilters" }); dispatch({ type: "clearDraft" }); dispatch({ type: "applyFilters" }); }}
                        />
                      )
                      : `No ${state.tab} available.`}
              </li>
            ) : (
              groups.map((group) => (
                <li key={group.key} className="contents">
                  {group.label ? (
                    <p className="px-1 pt-2 pb-1 text-xs font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
                      {group.label}
                    </p>
                  ) : null}
                  <ul className="flex flex-col">
                    {group.items.map((item) => {
                      const on = state.selected.includes(item.key);
                      const blocked = !on && atMax;
                      if (renderPlayerRow && item.kind === "player") {
                        return (
                          <li key={item.key} className="tps-row-shared" data-selected={on ? "true" : "false"}>
                            {renderPlayerRow(item, { on, blocked, toggle: () => dispatch({ type: "toggle", key: item.key, max }) })}
                          </li>
                        );
                      }
                      return (
                        <li key={item.key} className="tps-row" data-selected={on ? "true" : "false"}>
                          <button
                            type="button"
                            className="tps-row-main"
                            aria-pressed={on}
                            disabled={blocked}
                            aria-label={single ? `Choose ${item.label}` : `Add ${item.label}`}
                            onClick={() => (single ? onApply([item.key]) : dispatch({ type: "toggle", key: item.key, max }))}
                          >
                            <SheetItemIdentity item={item} valueLabel={valueLabel} />
                            {single ? null : (
                              <span className="tps-check" aria-hidden="true" data-on={on ? "true" : "false"}>
                                {on ? <Icon name="check" size="sm" /> : null}
                              </span>
                            )}
                          </button>
                          {onInfo && item.kind === "player" ? (
                            <button type="button" className="tps-info" aria-label={`${item.label} player card`} onClick={() => onInfo(item)}>
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 11v5M12 7.5h.01" />
                              </svg>
                            </button>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))
            )}
          </ul>

          {filtersOpen && state.draft ? (
            <div ref={panelRef} id={filterPanelId} className="tps-filter-panel" role="group" aria-label="Filters">
              <div className="tps-filter-scroll">
                <FilterGroup title="Position">
                  {positions.map((position) => (
                    <FilterChip key={position} label={position} on={state.draft!.positions.includes(position)} onClick={() => dispatch({ type: "draftPosition", position })} />
                  ))}
                </FilterGroup>
                <FilterGroup title="Condition">
                  {SHEET_CONDITIONS.map((condition) => (
                    <FilterChip key={condition.value} label={condition.label} on={state.draft!.conditions.includes(condition.value)} onClick={() => dispatch({ type: "draftCondition", condition: condition.value })} />
                  ))}
                </FilterGroup>
              </div>
              <div className="tps-footer">
                <Button variant="secondary" onClick={() => dispatch({ type: "clearDraft" })}>
                  Clear
                </Button>
                <Button fullWidth onClick={() => dispatch({ type: "applyFilters" })}>
                  Apply
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        {!filtersOpen && !single ? (
          <footer className="tps-footer">
            <p className="text-xs tabular-nums shrink-0" style={{ color: "var(--color-text-secondary)" }} aria-live="polite">
              {summary.count} selected
              {summary.total > 0 ? <span style={{ color: "var(--color-text-muted)" }}> · {Math.round(summary.total).toLocaleString()}</span> : null}
              {atMax ? <span style={{ color: "var(--color-warning)" }}> · max {max}, remove one to add another</span> : null}
            </p>
            <Button fullWidth onClick={() => onApply(state.selected)}>
              {applyLabel(state.selected, initialSelected)}
            </Button>
          </footer>
        ) : null}
      </div>
    </div>
  );
  // Portaled: a fixed backdrop inside a transformed/filtered ancestor is positioned against it, not the viewport.
  return typeof document === "undefined" ? dialog : createPortal(dialog, document.body);
}

/** Open on Picks only when the side already holds picks and no players. */
function firstTab(items: SheetItem[], selected: string[]): "players" | "picks" {
  const kinds = selected.map((key) => items.find((i) => i.key === key)?.kind);
  return kinds.length > 0 && kinds.every((k) => k === "pick") ? "picks" : "players";
}

function FilterGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h3 className="text-xs font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
        {title}
      </h3>
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

function FilterChip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className="tps-filter-chip" aria-pressed={on} data-on={on ? "true" : "false"} onClick={onClick}>
      {label}
    </button>
  );
}

/** The row identity shared by every caller: avatar, position, name, team and age; picks use the pick row. */
function SheetItemIdentity({ item, valueLabel }: { item: SheetItem; valueLabel?: string }) {
  if (item.kind === "pick") {
    return (
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="min-w-0 flex-1">
          <PickRow dense round={item.round} pickNo={item.pickNo} label={item.label} context={item.detail ?? null} />
        </span>
        {item.value != null ? <ValueStat value={Math.round(item.value).toLocaleString()} label={valueLabel} /> : null}
      </span>
    );
  }
  const meta = [item.team, item.age ? `Age ${item.age}` : null, item.detail].filter(Boolean).join(" · ") || "Player";
  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <PlayerIdentity
        playerId={item.photoId ?? null}
        fallbackLabel={item.label.split(" ").map((w) => w[0]).slice(0, 2).join("")}
        name={item.label}
        position={item.position}
        tier={item.tier}
        injuryStatus={item.injury}
        disableQuickView
        className="min-w-0 flex-1"
      >
        {meta}
      </PlayerIdentity>
      {item.value != null ? <ValueStat value={Math.round(item.value).toLocaleString()} label={valueLabel} /> : null}
    </span>
  );
}

/**
 * The compact per-side summary shown on the trade page once the sheet is
 * closed: label, count and total value, the picked assets as removable chips,
 * and one big tap target (the whole header) that opens the sheet.
 */
export function TradeSideSummary({
  label,
  tone,
  items,
  onOpen,
  onRemove,
  hint,
  testId,
}: {
  label: string;
  tone: "danger" | "success";
  items: SheetItem[];
  onOpen: () => void;
  onRemove: (key: string) => void;
  hint?: string;
  testId?: string;
}) {
  const summary = summarizeItems(items);
  const color = sideDotColor(tone);
  const parts = [summary.players ? `${summary.players} player${summary.players === 1 ? "" : "s"}` : "", summary.picks ? `${summary.picks} pick${summary.picks === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
  return (
    <div className="glass-surface flex min-w-0 flex-col gap-1 p-2" data-testid={testId}>
      <button
        type="button"
        className="tps-side-open"
        aria-label={items.length ? `${label}: ${parts}. Edit` : `${label}: add players or picks`}
        onClick={onOpen}
      >
        <span className="flex min-w-0 flex-col items-start gap-0.5 text-left">
          <span className="flex items-center gap-1.5 text-xs font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
            <span aria-hidden="true" className="inline-block" style={{ width: 6, height: 6, borderRadius: "50%", background: color }} />
            {label}
          </span>
          {items.length ? (
            <span className="text-sm font-extrabold tabular-nums">
              {parts}
              {summary.total > 0 ? <span className="text-xs font-normal" style={{ color: "var(--color-text-muted)" }}> · {Math.round(summary.total).toLocaleString()}</span> : null}
            </span>
          ) : (
            <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {hint ?? "Add players or picks"}
            </span>
          )}
        </span>
        <span className="tps-side-add" aria-hidden="true" style={{ color: "var(--color-accent)" }}>
          {items.length ? "Edit" : "+ Add"}
        </span>
      </button>
      {items.length ? (
        <ul className="tps-chips tps-side-chips" aria-label={`${label} assets`}>
          {items.map((item) => (
            <li key={item.key} className="tps-chip">
              <span className="tps-chip-name">{item.kind === "player" ? <PlayerName name={item.label} short /> : item.label}</span>
              <button type="button" aria-label={`Remove ${item.label}`} onClick={() => onRemove(item.key)}>
                <Icon name="close" size="sm" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
