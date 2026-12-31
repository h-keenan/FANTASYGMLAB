"use client";

import { useCallback } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens } from "@/context/ValuationLensContext";
import { clearTodaySnapshot } from "@/lib/todaySnapshot";

/**
 * What to do once a league's settings answers are saved, so no number is stale: the save itself already empties the request
 * cache (every write does, lib/requestCache.ts), so this drops the stored copies of Today and reads the league's type again
 * (its valuation lens can change with it). Pages that are open then read their own data again.
 */
export function useAfterLeagueSettingsSaved(leagueId: string): () => void {
  const { session } = useAuth();
  const { redetect } = useValuationLens(leagueId);
  const userId = session?.user?.id;
  return useCallback(() => {
    clearTodaySnapshot(userId, leagueId, "Dynasty");
    clearTodaySnapshot(userId, leagueId, "Non-Dynasty");
    redetect();
  }, [userId, leagueId, redetect]);
}
