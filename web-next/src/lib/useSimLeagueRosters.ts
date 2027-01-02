import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import { simGameReasonMessage, type SimLeagueRosterTeam } from "@/lib/simGame";

export type SimLeagueRostersState =
  | { status: "loading" }
  | { status: "ready"; teams: SimLeagueRosterTeam[] }
  | { status: "error"; message?: string };

/**
 * Every team's roster from ONE request (GET /league/rosters): the League tab's Teams and Players views and the
 * trade partner list. Refetches when `tick` changes (a move was made) or `attempt` is bumped (retry). Pass
 * `enabled: false` to hold the request until the view is opened. `inDraft`: read the draft's trade assets instead (the rosters page waits for the draft).
 */
export function useSimLeagueRosters(gameId: string, tick: number, attempt = 0, enabled = true, inDraft = false): SimLeagueRostersState {
  const [state, setState] = useState<{ key: string; value: SimLeagueRostersState } | null>(null);
  const key = `${gameId}:${tick}:${attempt}`;
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    // In a draft the rosters page has no answer; the draft's trade assets carry every team in the same shape.
    const load = inDraft ? Promise.resolve(api.getSimDraftTradeAssets(gameId)).then((b) => ({ ...b, teams: b.roster_teams })) : Promise.resolve(api.getSimLeagueRosters(gameId));
    load.then(
      (body) => {
        if (cancelled) return;
        setState({ key, value: !body || body.reason || !body.teams ? { status: "error", message: body?.reason ? body.message || simGameReasonMessage(body.reason, body) : undefined } : { status: "ready", teams: body.teams } });
      },
      () => {
        if (!cancelled) setState({ key, value: { status: "error" } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [gameId, key, enabled, inDraft]);
  // Keep showing the last good data while a refresh is in flight (no flash to a skeleton after a move).
  if (!state) return { status: "loading" };
  if (state.key !== key && state.value.status === "error") return { status: "loading" };
  return state.value;
}
