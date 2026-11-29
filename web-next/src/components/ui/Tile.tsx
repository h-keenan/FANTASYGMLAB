"use client";

import type { CSSProperties, ReactNode } from "react";

import { bentoHeight } from "@/lib/todayBento";
import type { OverviewState } from "@/lib/todayOverview";

const DOT_COLOR: Record<OverviewState, string> = { ok: "var(--color-success)", act: "var(--color-warning)", muted: "var(--color-text-muted)" };
const DOT_NAME: Record<OverviewState, string> = { ok: "Handled", act: "Needs action", muted: "Unavailable" };

/** The tile's status dot: green = handled, amber = act, grey = unavailable. Never red. */
export function StatusDot({ state }: { state: OverviewState }) {
  return (
    <span role="img" aria-label={DOT_NAME[state]} data-testid="overview-state" data-state={state} className="shrink-0" style={{ width: 10, height: 10, borderRadius: "var(--radius-pill)", background: DOT_COLOR[state] }} />
  );
}

/**
 * THE glass tile of the bento layouts (docs/ui-patterns.md, "Tile"): a liquid-glass surface with an uppercase kicker, a status
 * dot and free content. Height is fixed per span (`lib/todayBento.ts`), the same numbers the loading skeleton uses, so nothing
 * jumps. When `onToggle` is set the whole tile is the tap target (a real button behind the content); links inside the content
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
}) {
  return (
    <div
      id={id}
      data-testid={testId}
      data-tile-span={span}
      aria-hidden={loading ? true : undefined}
      className="glass-surface relative flex min-w-0 flex-col gap-2 overflow-hidden p-3.5"
      style={{ gridColumn: span === 2 ? "1 / -1" : undefined, height: bentoHeight(span), ...style }}
    >
      {onToggle && !loading ? (
        <button type="button" onClick={onToggle} aria-expanded={expanded} aria-controls={controls} aria-label={label ?? kicker} data-testid={testId ? `${testId}-toggle` : undefined} className="absolute inset-0 h-full w-full" style={{ background: "transparent", border: 0, borderRadius: "inherit" }} />
      ) : null}
      <div className="pointer-events-none relative flex h-5 min-w-0 shrink-0 items-center justify-between gap-2 leading-none">
        <span className="truncate text-[0.6875rem] font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
          {kicker}
        </span>
        <span className="flex min-w-0 shrink-0 items-center gap-2">
          {trailing}
          {state ? <StatusDot state={state} /> : null}
        </span>
      </div>
      <div className="pointer-events-none relative flex min-h-0 min-w-0 flex-1 flex-col justify-start gap-1.5 [&_a]:pointer-events-auto [&_button]:pointer-events-auto">{children}</div>
    </div>
  );
}
