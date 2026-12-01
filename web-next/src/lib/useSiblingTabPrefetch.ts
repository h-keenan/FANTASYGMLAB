"use client";

import { useEffect } from "react";

import { prefetchLeagueTabs, type LeagueTab } from "@/lib/api";

const PREFETCH_DELAY_MS = 2_500;

/**
 * Once the page the user asked for has painted and the browser is idle, warm the other league tabs' data so Today /
 * My Team / Matchup / Waivers open from memory (stale-while-revalidate, see requestCache.ts). Skipped on Save-Data
 * connections and when offline, never blocks the page, and a repeat within the cache window sends nothing.
 */
export function useSiblingTabPrefetch(leagueId: string, lens: string, current: LeagueTab, enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData || navigator.onLine === false) return;
    let cancelled = false;
    let idle: number | null = null;
    const w = window as Window & { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    const run = () => {
      if (w.requestIdleCallback) idle = w.requestIdleCallback(() => void prefetchLeagueTabs(leagueId, lens, current, () => cancelled));
      else void prefetchLeagueTabs(leagueId, lens, current, () => cancelled);
    };
    const timer = window.setTimeout(run, PREFETCH_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idle !== null) w.cancelIdleCallback?.(idle);
    };
  }, [leagueId, lens, current, enabled]);
}
