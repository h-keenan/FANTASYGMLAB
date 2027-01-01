"use client";

import { useEffect, useState } from "react";

import { api } from "@/lib/api";
import { toUserErrorMessage } from "@/lib/errorMessages";
import type { DeskLive } from "@/lib/deskTypes";
import { pollIntervalMs } from "@/lib/deskView";
import { isMissingEndpoint } from "@/lib/deskStore";
import { loadData, type LoadState } from "@/lib/loadState";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";

/** The answer for a server that has no live feed yet (404): no games, said plainly, never an error. */
export const NO_LIVE_FEED: DeskLive = { ok: true, state: "quiet", games: [], message: "Games are not available yet." };

const LIVE = new Set(["live", "halftime", "delayed"]);

/** True while any game in the feed is on. */
export const anyLiveGame = (live: DeskLive | null): boolean => Boolean(live?.games?.some((g) => LIVE.has(g.state ?? "")));

/**
 * This week's games from GET /v1/desk/live (the read the app's Desk polls). Reads again at the server's own pace while a game is on and
 * the tab is open; a failed refresh keeps the games on screen (lib/loadState.ts). An older server (404) is the quiet "no games" answer.
 */
export function useDeskLive(enabled: boolean): { state: LoadState<DeskLive>; retry: () => void } {
  const [tick, setTick] = useState(0);
  const { state, retry } = useRefreshableLoad<DeskLive>(
    (signal) => {
      if (!enabled) return new Promise<DeskLive>(() => {});
      return api.getDeskLive(signal).catch((err: unknown) => {
        if (isMissingEndpoint(err)) return NO_LIVE_FEED;
        throw err;
      });
    },
    enabled ? "live" : "waiting",
    tick,
    (err) => toUserErrorMessage(err, "Couldn't load the games. Try again."),
  );
  const live = loadData(state);
  const every = anyLiveGame(live) ? (pollIntervalMs(live?.poll_hint_seconds) ?? 30_000) : null;
  useEffect(() => {
    if (every == null) return;
    const id = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") setTick((n) => n + 1);
    }, every);
    return () => clearInterval(id);
  }, [every]);
  return { state, retry };
}
