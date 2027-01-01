"use client";

import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";

import { TILE_VALUE_STEPS } from "@/lib/playerPage";

/**
 * Big stat-tile value text that never breaks inside a word. It wraps only at spaces (`overflow-wrap: normal`,
 * `word-break: keep-all`) and, when the longest word does not fit the tile width, steps the font down the type ramp
 * (display, headline, title) until it does. Re-fits on resize. Mobile twin: fitTileValueStep in lib/playerPage.ts.
 */
export function FitText({ children, className, style, testId, steps = TILE_VALUE_STEPS }: { /** Type ramp steps, largest first (default display, headline, title). */ steps?: readonly string[]; children: ReactNode; className?: string; style?: CSSProperties; testId?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      for (const step of steps) {
        el.style.fontSize = `var(--text-${step})`;
        el.dataset.fitStep = step;
        if (el.scrollWidth <= el.clientWidth + 1) return;
      }
    };
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const parent = el.parentElement;
    if (!parent) return;
    let last = parent.clientWidth;
    const ro = new ResizeObserver(() => {
      if (parent.clientWidth === last) return;
      last = parent.clientWidth;
      fit();
    });
    ro.observe(parent);
    return () => ro.disconnect();
  }, [children, steps]);
  return (
    <span ref={ref} className={className} style={{ display: "block", overflowWrap: "normal", wordBreak: "keep-all", hyphens: "none", ...style }} data-testid={testId}>
      {children}
    </span>
  );
}
