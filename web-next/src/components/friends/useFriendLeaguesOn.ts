"use client";

import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import { leaguesEntryVisible } from "@/lib/simLeagues";

/** "loading" until the first answer. "on" only for a clean options answer; every other answer (off, signed out, offline, a server error) is "off". */
export type FriendLeaguesState = { status: "loading" | "on" | "off" };

/**
 * Can this person start or join a real friends league right now? The same read the Fantasy Sim home uses for its "Friends leagues" tile
 * (`/v1/sim/lobbies/options`, `leaguesEntryVisible`), so the onboarding step is offered exactly when the lobby pages are. It needs a
 * session: a signed-out visitor gets "off" and sees the ordinary practice card. Asked once; callers must not swap what they show once a step is on screen.
 * App twin: mobile/src/components/friends/useFriendLeaguesOn.ts.
 */
export function useFriendLeaguesOn(enabled = true): FriendLeaguesState {
  const [state, setState] = useState<FriendLeaguesState>({ status: "loading" });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => api.getSimLobbyOptions())
      .then((res) => !cancelled && setState({ status: leaguesEntryVisible(res) ? "on" : "off" }))
      .catch(() => !cancelled && setState({ status: "off" }));
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return state;
}
