import type { ReactNode } from "react";

/**
 * The one desktop layout helper for "main + side" and "two columns" (docs/ui-patterns.md, "Desktop width").
 *
 * Below 1440px the three wrappers are `display: contents`, so the children are still direct children of the page shell:
 * the DOM order, spacing and size are exactly what a phone and a narrow window already get. From 1440px (the content
 * column beside the sidebar is then about 1140px) the wrappers become a grid. `main` always comes first in the DOM and is
 * the left column, `side` comes after it and is the right column, so the visual order equals the DOM order and the tab
 * order never jumps.
 *
 * - `side="rail"` (default): a narrow right rail that sticks under the top and never grows past the window height.
 * - `side="wide"`: a broader right column for a verdict or a result panel, not sticky.
 * - `side="half"`: two equal columns, not sticky.
 * An empty side collapses: the main column goes back to the reading width (centred, or left aligned with `solo="full"`), so it is never left beside a hole.
 * `solo="full"` lets a data table in the main column keep the whole width while everything else stays at reading width,
 * left aligned with it (mark that child with the `desk-wide` class). `foot` is a full-width row under both columns.
 */
export function DeskColumns({
  main,
  side,
  foot,
  sideSize = "rail",
  solo = "prose",
  testId,
}: {
  main: ReactNode;
  side?: ReactNode;
  foot?: ReactNode;
  sideSize?: "rail" | "wide" | "half";
  solo?: "prose" | "full";
  testId?: string;
}) {
  return (
    <div className="desk" data-side={sideSize} data-solo={solo} data-testid={testId}>
      <div className="desk-main">{main}</div>
      <div className="desk-side">{side}</div>
      {foot ? <div className="desk-foot">{foot}</div> : null}
    </div>
  );
}

/** Cards that read in rows (a ledger, a grid of ideas): one column below 1440px, two columns from 1440px, DOM order kept row by row. */
export function DeskGrid({ children, className = "", testId }: { children: ReactNode; className?: string; testId?: string }) {
  return (
    <div className={`desk-grid flex flex-col ${className}`.trim()} data-testid={testId}>
      {children}
    </div>
  );
}
