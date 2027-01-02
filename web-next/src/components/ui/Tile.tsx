"use client";

import { Facts } from "@/components/ui/Facts";
import type { CSSProperties, ReactNode } from "react";

import { BENTO_QUIET_WIDE_MIN_HEIGHT, bentoMinHeight, type BentoMode } from "@/lib/todayBento";
import type { OverviewState } from "@/lib/todayOverview";

import type { CategoryKey } from "@/lib/colorMeaning";
import { TILE_GLYPH, TILE_RADIUS, TILE_SIZE, TILE_TINT } from "@/lib/topicColors";

/** A status row is at least this tall (px): the 36px icon tile, a 17px title and a 14px line with room to breathe. */
export const TILE_ROW_MIN_HEIGHT = BENTO_QUIET_WIDE_MIN_HEIGHT;

const DOT_COLOR: Record<OverviewState, string> = { ok: "var(--color-success)", act: "var(--color-warning)", muted: "var(--color-text-muted)" };
const DOT_NAME: Record<OverviewState, string> = { ok: "Handled", act: "Needs action", muted: "Unavailable" };

/** Category -> its tint token (colour with meaning: the module icon tile + header dot ONLY, never status). */
const CATEGORY_VAR: Record<CategoryKey, string> = {
  lineup: "var(--color-cat-lineup)",
  waivers: "var(--color-cat-waivers)",
  trades: "var(--color-cat-trades)",
  news: "var(--color-cat-news)",
  playoffs: "var(--color-cat-playoffs)",
  nextWeek: "var(--color-cat-next-week)",
};

const CATEGORY_ICON: Record<CategoryKey, ReactNode> = {
  lineup: (<><rect x="6" y="4" width="12" height="16" rx="2" /><path d="M9 9h6M9 13h6M9 17h3" /></>),
  waivers: (<><circle cx="9" cy="8" r="3.2" /><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M18 8v6M15 11h6" /></>),
  trades: (<path d="M4 8h14l-3-3M20 16H6l3 3" />),
  news: (<><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M8 9h8M8 12.5h8M8 16h5" /></>),
  playoffs: (<path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H5v2a3 3 0 0 0 3 3M16 6h3v2a3 3 0 0 1-3 3M12 13v4M9 20h6" />),
  nextWeek: (<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></>),
};

/** The category icon tile (module 5: 36px, radius 11, tinted fill, no outline). Decorative: the title names the module. */
export function CategoryTile({ category }: { category: CategoryKey }) {
  const k = CATEGORY_VAR[category];
  return (
    <span
      aria-hidden="true"
      data-testid="tile-category-icon"
      data-category={category}
      className="flex shrink-0 items-center justify-center"
      style={{ width: TILE_SIZE, height: TILE_SIZE, borderRadius: TILE_RADIUS, color: k, background: `color-mix(in srgb, ${k} ${TILE_TINT}%, transparent)` }}
    >
      <svg width={TILE_GLYPH} height={TILE_GLYPH} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {CATEGORY_ICON[category]}
      </svg>
    </span>
  );
}

/**
 * The tile's header dot. With a `category` it is not drawn (screen-reader name only: the module's tint lives on the icon tile and
 * the status on its chip); without one it keeps the status colours: green = handled, amber = act, grey = unavailable. Never red.
 */
export function StatusDot({ state, category }: { state: OverviewState; category?: CategoryKey }) {
  const color = DOT_COLOR[state];
  // A categorised tile carries its status in ONE place (its chip / figure), never also as a coloured dot: the dot stays only as
  // the screen-reader name.
  if (category) return <span role="img" aria-label={DOT_NAME[state]} data-testid="overview-state" data-state={state} className="sr-only" />;
  return (
    <span role="img" aria-label={DOT_NAME[state]} data-testid="overview-state" data-state={state} className="shrink-0" style={{ width: 10, height: 10, borderRadius: "var(--radius-pill)", background: color }} />
  );
}

/** The quiet tile's status icon: a check (handled) or an info mark (unavailable / neutral). Decorative; the dot carries the name. */
function QuietIcon({ state }: { state?: OverviewState }) {
  const color = state === "ok" ? "var(--color-success)" : state === "act" ? "var(--color-warning)" : "var(--color-text-muted)";
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0" data-testid="tile-quiet-icon">
      <circle cx="12" cy="12" r="9" />
      {state === "ok" ? <path d="M8 12.5l2.7 2.7L16 9.5" /> : <path d="M12 11v5M12 7.8v.1" />}
    </svg>
  );
}

/**
 * THE glass tile of the bento layouts (docs/ui-patterns.md, "Tile"): a liquid-glass surface with an  kicker, a status
 * dot and free content. Height follows the tile's mode (`lib/todayBento.ts`): fixed per span when it has content, compact when
 * `quiet` (nothing to draw: `summary` is centred with a status icon, and a wide one is a single line), the full height while
 * `loading` (the skeleton). When `onToggle` is set the whole tile is the tap target (a real button behind the content); links inside the content
 * stay usable because content sits above it. `loading` draws the tile's silhouette instead of content. Mobile twin:
 * components/Tile.tsx.
 */
export function Tile({
  kicker,
  state,
  span = 1,
  children,
  onToggle,
  expanded,
  controls,
  label,
  testId,
  id,
  style,
  loading = false,
  trailing,
  quiet = false,
  summary,
  category,
  info,
  className = "",
}: {
  kicker: string;
  state?: OverviewState;
  span?: 1 | 2;
  children?: ReactNode;
  onToggle?: () => void;
  expanded?: boolean;
  controls?: string;
  /** Accessible name for the toggle. */
  label?: string;
  testId?: string;
  id?: string;
  style?: CSSProperties;
  loading?: boolean;
  /** A small node left of the status dot (a bid / value chip). */
  trailing?: ReactNode;
  /** Nothing to draw: render `summary` compactly instead of `children`. */
  quiet?: boolean;
  summary?: string;
  /** The module's category tint (icon tile + header dot only). */
  category?: CategoryKey;
  /** The tile's beginner-only "?" (InfoMark), inline right after the kicker. */
  info?: ReactNode;
  /** Extra classes on the tile (the phone folds a tile into the hero or an Also today row with one of these). */
  className?: string;
}) {
  const mode: BentoMode = loading ? "loading" : quiet ? "quiet" : "full";
  const wideQuiet = mode === "quiet" && span === 2;
  const toggle =
    onToggle && !loading ? (
      <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls={controls} aria-label={label ?? kicker} data-testid={testId ? `${testId}-toggle` : undefined} className="absolute inset-0 h-full w-full" style={{ background: "transparent", border: 0, borderRadius: "inherit" }} />
    ) : null;
  const kickerEl = (
    <span className="flex min-w-0 items-center gap-2">
      {category ? <CategoryTile category={category} /> : null}
      <span className="text-body-sm font-semibold [overflow-wrap:anywhere]" style={{ color: "var(--color-text-secondary)" }}>
        {kicker}
      </span>
      {info ? <span className="pointer-events-auto relative shrink-0">{info}</span> : null}
    </span>
  );
  const shell = { id, "data-testid": testId, "data-tile-span": span, "data-tile-mode": mode, "aria-hidden": loading ? true : undefined } as const;
  const minHeight = bentoMinHeight(span, mode);
  if (wideQuiet) {
    // A status row (module 5): icon tile, a 17px title, a 14px line, the help mark and chip. On the phone the rows of a run sit in ONE
    // glass card (`.tile-group`, TodayOverview) and draw as plain rows at least 64px tall; from 768 each is its own glass tile again.
    return (
      <div {...shell} className={`tile-row relative flex min-w-0 items-center gap-3 px-4 py-3 ${className}`} style={{ gridColumn: "1 / -1", minHeight: TILE_ROW_MIN_HEIGHT, ...style }}>
        {toggle}
        {category ? <CategoryTile category={category} /> : <QuietIcon state={state} />}
        <div className="pointer-events-none relative flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="text-title-sm font-semibold leading-tight [overflow-wrap:anywhere]" style={{ color: "var(--color-text-primary)" }}>{kicker}</span>
            {info ? <span className="pointer-events-auto relative shrink-0">{info}</span> : null}
          </span>
          <span className="min-w-0 break-words text-body-sm leading-snug" style={{ color: "var(--color-text-secondary)" }} data-testid="overview-status">
            {summary ? <Facts text={summary} /> : summary}
          </span>
        </div>
        <span className="pointer-events-none relative flex min-w-0 shrink-0 items-center gap-2">
          {trailing}
          {state ? <StatusDot state={state} category={category} /> : null}
        </span>
      </div>
    );
  }
  return (
    <div {...shell} data-press={onToggle && !loading ? "card" : undefined} className={`glass-surface relative flex min-w-0 flex-col gap-2 p-3.5 ${className}`} style={{ gridColumn: span === 2 ? "1 / -1" : undefined, minHeight, ...style }}>
      {toggle}
      <div className={`pointer-events-none relative flex ${category ? "h-9" : "h-5"} min-w-0 shrink-0 items-center justify-between gap-2 leading-none`}>
        {kickerEl}
        <span className="flex min-w-0 shrink-0 items-center gap-2">
          {trailing}
          {state ? <StatusDot state={state} category={category} /> : null}
        </span>
      </div>
      {mode === "quiet" ? (
        <div className="pointer-events-none relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-2 text-center">
          <QuietIcon state={state} />
          <span className="break-words text-sm font-bold" style={{ color: "var(--color-text-secondary)" }} data-testid="overview-status">
            {summary ? <Facts text={summary} /> : summary}
          </span>
        </div>
      ) : (
        <div className={`pointer-events-none relative flex min-h-0 min-w-0 flex-1 flex-col ${span === 2 ? "justify-center" : "justify-start"} gap-2 [&_a]:pointer-events-auto [&_button]:pointer-events-auto`}>{children}</div>
      )}
    </div>
  );
}
