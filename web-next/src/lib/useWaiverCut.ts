"use client";

import { useEffect, useState } from "react";

import { api, type WaiversResponse } from "@/lib/api";
import { waiverCutFor, waiverLeadId, type DecisionItem } from "@/lib/decisionQueue";

/**
 * The waivers read behind Today's "Waiver adds" row: the cut for the lead add (the add -> drop pair), the claim guidance (the
 * bid or priority line), the instant-add steal and the Waiver Board's best move. Read whenever Today is live, NOT only when the
 * dashboard queue names a lead add: with no Priority Add the board is the only place a best move can come from, and skipping
 * the read made the row say "No adds worth it" while the board (#2329) had one. `state` lets the row say "checking" or
 * "unavailable" instead of that false "no adds". `startRead` is the below-the-fold gate (lib/useAfterFullDashboard.ts): until it opens
 * the read has not left and `state` stays "pending". Mobile twin: the waivers query in DashboardScreen.
 */
export type WaiverReadState = "pending" | "ready" | "unavailable";

export function useWaiverCut(leagueId: string, lens: string, enabled: boolean, items: ReadonlyArray<DecisionItem>, startRead: boolean = true) {
  const addId = enabled ? waiverLeadId(items) : null;
  const key = `${leagueId}|${lens}`;
  const [loaded, setLoaded] = useState<{ key: string; waivers: WaiversResponse | null } | null>(null);
  useEffect(() => {
    if (!enabled || !startRead) return;
    let cancelled = false;
    api
      .getLeagueWaivers(leagueId, lens, 25)
      .then((waivers) => {
        if (!cancelled) setLoaded({ key, waivers });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ key, waivers: null });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, startRead, leagueId, lens, key]);
  const settled = enabled && loaded?.key === key ? loaded : null;
  const waivers = settled?.waivers ?? null;
  const state: WaiverReadState = !enabled ? "ready" : !settled ? "pending" : waivers ? "ready" : "unavailable";
  return { cut: waiverCutFor(waivers, addId), waivers, state };
}
