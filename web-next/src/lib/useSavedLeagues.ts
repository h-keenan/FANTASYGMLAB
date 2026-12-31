"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { accountEpoch, subscribeAccountEpoch } from "@/lib/accountCaches";

import { supabase } from "@/lib/supabase";
import { shareSavedLeaguesRead } from "@/lib/savedLeaguesShare";
import { maskSavedLeagueRows } from "@/lib/privacy";
import { readSavedLeagues, savedLeagueColumns } from "@/lib/archivedLeagues";

export interface SavedLeagueRow {
  league_id: string;
  league_name: string | null;
}

export type SavedLeaguesStatus = "idle" | "loading" | "ready" | "error";

type RawRows = SavedLeagueRow[];

const fetchRows = (): Promise<RawRows> =>
  readSavedLeagues<SavedLeagueRow>((withArchivedAt) =>
    Promise.resolve(supabase.from("saved_leagues").select(savedLeagueColumns("league_id, league_name", withArchivedAt))),
  ).then(({ data, error }) => {
    if (error) throw error;
    return (data ?? []) as RawRows;
  });

/**
 * The signed-in user's saved leagues for the header and the league switcher. Fetched once per league page (not lazily when the
 * switcher opens, so the header can resolve a league id to its real name when a link forgot `?name=`), with a real status:
 * a failed load is `error` with `reload()`, never an empty list that reads as "no other leagues". Callers within
 * a few seconds share one read; `reload()` always goes to the network.
 */
export function useSavedLeagues(enabled: boolean): { rows: SavedLeagueRow[]; status: SavedLeaguesStatus; reload: () => void } {
  const [rows, setRows] = useState<SavedLeagueRow[]>([]);
  const [status, setStatus] = useState<SavedLeaguesStatus>("idle");
  const [attempt, setAttempt] = useState(0);
  // Another account reads its own rows: the old one's are dropped with the shared read.
  const epoch = useSyncExternalStore(subscribeAccountEpoch, accountEpoch, accountEpoch);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatus("loading");
    shareSavedLeaguesRead(fetchRows, attempt > 0)
      .then((data) => {
        if (cancelled) return;
        setRows(maskSavedLeagueRows(data.map((row) => ({ ...row }))));
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, attempt, epoch]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { rows, status, reload };
}
