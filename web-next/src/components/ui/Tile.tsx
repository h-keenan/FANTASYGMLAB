"use client";

import type { CSSProperties, ReactNode } from "react";

import { bentoHeight, bentoMinHeight, type BentoMode } from "@/lib/todayBento";
import type { OverviewState } from "@/lib/todayOverview";

const DOT_COLOR: Record<OverviewState, string> = { ok: "var(--color-success)", act: "var(--color-warning)", muted: "var(--color-text-muted)" };
const DOT_NAME: Record<OverviewState, string> = { ok: "Handled", act: "Needs action", muted: "Unavailable" };

/** The tile's status dot: green = handled, amber = act, grey = unavailable. Never red. */
export function StatusDot({ state }: { state: OverviewState }) {
  return (
    <span role="img" aria-label={DOT_NAME[state]} data-testid="overview-state" data-state={state} className="shrink-0" style={{ width: 10, height: 10, borderRadius: "var(--radius-pill)", background: DOT_COLOR[state] }} />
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
 * THE glass tile of the bento layouts (docs/ui-patterns.md, "Tile"): a liquid-glass surface with an uppercase kicker, a status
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
}) {
  const mode: BentoMode = loading ? "loading" : quiet ? "quiet" : "full";
  const wideQuiet = mode === "quiet" && span === 2;
  const toggle =
    onToggle && !loading ? (
      <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls={controls} aria-label={label ?? kicker} data-testid={testId ? `${testId}-toggle` : undefined} className="absolute inset-0 h-full w-full" style={{ background: "transparent", border: 0, borderRadius: "inherit" }} />
    ) : null;
  const kickerEl = (
    <span className="truncate text-[0.6875rem] font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
      {kicker}
    </span>
  );
  const shell = { id, "data-testid": testId, "data-tile-span": span, "data-tile-mode": mode, "aria-hidden": loading ? true : undefined } as const;
  const height = bentoHeight(span, mode) ?? undefined;
  const minHeight = bentoMinHeight(span, mode) ?? undefined;
  if (wideQuiet) {
    // One compact line: icon, kicker, the status, the dot.
    return (
      <div {...shell} className="glass-surface relative flex min-w-0 flex-col justify-center overflow-hidden px-3.5" style={{ gridColumn: "1 / -1", height, ...style }}>
        {toggle}
        <div className="pointer-events-none relative flex h-5 min-w-0 shrink-0 items-center gap-2 leading-none">
          <QuietIcon state={state} />
          <span className="shrink-0">{kickerEl}</span>
          <span className="min-w-0 flex-1 truncate text-sm font-bold" style={{ color: "var(--color-text-secondary)" }} data-testid="overview-status">
            {summary}
          </span>
          <span className="flex min-w-0 shrink-0 items-center gap-2">
            {trailing}
            {state ? <StatusDot state={state} /> : null}
          </span>
        </div>
      </div>
    );
  }
  return (
    <div {...shell} data-press={onToggle && !loading ? "card" : undefined} className="glass-surface relative flex min-w-0 flex-col gap-2 overflow-hidden p-3.5" style={{ gridColumn: span === 2 ? "1 / -1" : undefined, height, minHeight, ...style }}>
      {toggle}
      <div className="pointer-events-none relative flex h-5 min-w-0 shrink-0 items-center justify-between gap-2 leading-none">
        {kickerEl}
        <span className="flex min-w-0 shrink-0 items-center gap-2">
          {trailing}
          {state ? <StatusDot state={state} /> : null}
        </span>
      </div>
      {mode === "quiet" ? (
        <div className="pointer-events-none relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-1.5 text-center">
          <QuietIcon state={state} />
          <span className="line-clamp-2 text-sm font-bold" style={{ color: "var(--color-text-secondary)" }} data-testid="overview-status">
            {summary}
          </span>
        </div>
      ) : (
        <div className={`pointer-events-none relative flex min-h-0 min-w-0 flex-1 flex-col ${span === 2 ? "justify-center" : "justify-start"} gap-1.5 [&_a]:pointer-events-auto [&_button]:pointer-events-auto`}>{children}</div>
      )}
    </div>
  );
}
