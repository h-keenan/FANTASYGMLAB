import { useEffect, useMemo, useState } from "react";

import { api, type WaiverPlayer } from "@/lib/api";
import { fetchMissingPlayersById } from "@/lib/leaguePlayerSearch";
import type { ValuationLens } from "@/lib/valuationLens";
import { waiverPlayerFromRankedPlayer } from "@/lib/waiverSearch";

const NONE: WaiverPlayer[] = [];

/**
 * The free agents among the watched players. Whoever is on the loaded wire (offense and IDP) is taken from it; a watched player it does not
 * hold (it is the top 300) is looked up by id and kept when no roster in the league has them. While that lookup is running or has failed,
 * nobody may say "none are free agents": the caller shows loading or Try again. Twin on web and app.
 */
export function useWatchedFreeAgents(
  leagueId: string,
  lens: ValuationLens | null,
  loaded: readonly WaiverPlayer[] | null,
  targetIds: readonly string[] | null,
): { players: WaiverPlayer[]; pending: boolean; failed: boolean; retry: () => void } {
  const [answer, setAnswer] = useState<{ key: string; players: WaiverPlayer[]; failed: boolean }>({ key: "", players: NONE, failed: false });
  const [attempt, setAttempt] = useState(0);
  const onWire = useMemo(() => {
    if (!loaded || !targetIds) return NONE;
    const ids = new Set(targetIds);
    return loaded.filter((p) => ids.has(p.player_id));
  }, [loaded, targetIds]);
  const missing = useMemo(() => {
    if (!loaded || !targetIds) return "";
    const have = new Set(loaded.map((p) => p.player_id));
    return targetIds.filter((id) => !have.has(id)).sort().join(",");
  }, [loaded, targetIds]);
  const key = missing ? `${leagueId}|${lens}|${missing}|${attempt}` : "";
  useEffect(() => {
    if (!key || !lens) return undefined;
    let cancelled = false;
    Promise.all([fetchMissingPlayersById(leagueId, lens, missing.split(","), [], { strict: true }), api.getLeagueRosters(leagueId)])
      .then(([found, league]) => {
        if (cancelled) return;
        const rostered = new Set<string>();
        for (const roster of league.rosters) for (const id of Array.isArray(roster.players) ? roster.players : []) rostered.add(String(id));
        setAnswer({ key, players: found.filter((p) => !rostered.has(p.player_id)).map(waiverPlayerFromRankedPlayer), failed: false });
      })
      .catch(() => {
        if (!cancelled) setAnswer({ key, players: NONE, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [key, leagueId, lens, missing]);
  const answered = !key || answer.key === key;
  const deep = key && answered ? answer.players : NONE;
  return {
    players: useMemo(() => [...onWire, ...deep], [onWire, deep]),
    pending: !answered,
    failed: Boolean(key) && answered && answer.failed,
    retry: () => setAttempt((n) => n + 1),
  };
}
