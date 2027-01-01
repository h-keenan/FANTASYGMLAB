"use client";

import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import { isArchivedRow, readSavedLeagues } from "@/lib/archivedLeagues";
import { leagueSlots, type LeagueSlots, type SlotLeague } from "@/lib/leagueSlots";
import { isProOrNull } from "@/lib/plan";
import { supabase } from "@/lib/supabase";

type Row = { league_id: string; league_name: string | null; archived_at?: string | null };

/**
 * The plan's league spots and what uses them: the server's cap (GET /v1/me league_cap), the plan, and every saved row,
 * archived ones included (they hold a spot). "unknown" until all three are read, and when any read fails: nothing is claimed.
 * Mobile twin: mobile/src/lib/useLeagueSlots.ts.
 */
export function useLeagueSlots(): { slots: LeagueSlots; reload: () => void } {
  const [slots, setSlots] = useState<LeagueSlots>({ kind: "unknown" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.getMe(),
      readSavedLeagues<Row>(
        (withArchivedAt) => Promise.resolve(supabase.from("saved_leagues").select(withArchivedAt ? "league_id, league_name, archived_at" : "league_id, league_name")),
        "all",
      ),
    ])
      .then(([me, saved]) => {
        if (cancelled) return;
        if (saved.error || !saved.data) {
          setSlots({ kind: "unknown" });
          return;
        }
        const rows: SlotLeague[] = saved.data.map((row) => ({ league_id: row.league_id, league_name: row.league_name, archived: isArchivedRow(row) }));
        setSlots(leagueSlots({ cap: me.user.league_cap, isPro: isProOrNull(me.user), rows }));
      })
      .catch(() => {
        if (!cancelled) setSlots({ kind: "unknown" });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return { slots, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}
