"use client";

import { useEffect, useState } from "react";

import { api, type WaiversResponse } from "@/lib/api";
import { waiverCutFor, waiverLeadId, type DecisionItem } from "@/lib/decisionQueue";

/**
 * The waivers read for Today's lead waiver add: the cut it suggests (the add -> drop pair) and the claim guidance (the bid
 * or priority line). One small read, only when the queue names a waiver add; failing just leaves the row without them.
 * Mobile twin: the waivers query in DashboardScreen.
 */
export function useWaiverCut(leagueId: string, lens: string, enabled: boolean, items: ReadonlyArray<DecisionItem>) {
  const addId = enabled ? waiverLeadId(items) : null;
  const [loaded, setLoaded] = useState<{ addId: string; waivers: WaiversResponse } | null>(null);
  useEffect(() => {
    if (!addId) return;
    let cancelled = false;
    api
      .getLeagueWaivers(leagueId, lens, 25)
      .then((waivers) => {
        if (!cancelled) setLoaded({ addId, waivers });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, addId]);
  const waivers = addId && loaded?.addId === addId ? loaded.waivers : null;
  return { cut: waiverCutFor(waivers, addId), waivers };
}
