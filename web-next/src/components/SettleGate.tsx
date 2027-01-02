"use client";

import type { ReactNode } from "react";

import { SkeletonBlock } from "@/components/Skeleton";
import { SETTLE_DEADLINE_MS } from "@/lib/settle";
import { SettleContext, useSettleGate, useSettleSource } from "@/lib/useSettle";

/**
 * THE "page settles together" piece (docs/ui-patterns.md, "Page settles together"). While the sources that draw the top of the page
 * are loading, `skeleton` (the page's own silhouette, built from components/Skeleton.tsx, it carries the one screen-reader status) is
 * what shows; `children` are already mounted behind it (display: none) so they fetch and report. When every module that called
 * `useSettleSource` has answered, `ownAnswered` is true, or SETTLE_DEADLINE_MS passes, the skeleton is swapped for the page in one
 * step with one fade (`.content-reveal`, off under reduced motion). The swap never remounts anything, and once shown the page never
 * goes back to the skeleton. A module still out at the deadline keeps its own reserved slot (SettleSlot); a failed one keeps its Try again.
 * Mobile twin: mobile/src/components/SettleGate.tsx.
 */
export function SettleGate({
  ownAnswered = true,
  skeleton,
  children,
  deadlineMs = SETTLE_DEADLINE_MS,
  className = "flex flex-col flex-auto",
}: {
  /** The page's own sources (the ones it loads itself, not through a module that reports). */
  ownAnswered?: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  deadlineMs?: number;
  /** The wrapper keeps the flex chain pages rely on (`flex flex-col flex-auto` under the route template). */
  className?: string;
}) {
  const { store, settled, animate } = useSettleGate(ownAnswered, deadlineMs);
  return (
    <SettleContext.Provider value={store}>
      {settled ? null : skeleton}
      <div className={`${className}${settled && animate ? " content-reveal" : ""}`} style={settled ? undefined : { display: "none" }} data-settled={settled ? "true" : "false"}>
        {children}
      </div>
    </SettleContext.Provider>
  );
}

/**
 * A module's reserved place. While its own source has not answered it holds `height` (the height the loaded module has) as a
 * skeleton block, so whatever sits under it does not move when it lands; once answered it shows `children`. It reports to the
 * nearest SettleGate, so the page waits for it before the reveal.
 */
export function SettleSlot({ answered, height, radius, children }: { answered: boolean; height: number; radius?: string; children: ReactNode }) {
  useSettleSource(answered);
  if (!answered) return <SkeletonBlock height={height} radius={radius ?? "var(--radius-panel)"} />;
  return <>{children}</>;
}
