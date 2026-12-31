"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { api } from "@/lib/api";
import { createDraftFeed, type DraftFeed, type DraftRoom, type FeedStatus } from "@/lib/simLeagueDraft";

/** The room reads the page makes: the whole room with a short best-available list (the board makes its own reads for its filters). */
const ROOM_QUERY = "page=1&page_size=5";

export interface DraftView {
  room: DraftRoom | null;
  offsetMs: number;
  status: FeedStatus;
}

/**
 * The live copy of one league's draft room (lib/simLeagueDraft.ts createDraftFeed): one read at a time, only while the page is in front,
 * backing off on errors and reading again at once when the person comes back. Mobile twin: mobile/src/components/SimLeagueDraftHooks.ts.
 */
export function useDraftRoom(id: string): DraftView & { feed: { current: DraftFeed | null } } {
  const [view, setView] = useState<DraftView>({ room: null, offsetMs: 0, status: { phase: "loading", problem: null, message: "" } });
  const feedRef = useRef<DraftFeed | null>(null);
  useEffect(() => {
    const feed = createDraftFeed({
      readRoom: () => api.getLeagueDraft(id, ROOM_QUERY),
      readPoll: (since, have) => api.pollLeagueDraft(id, since, have),
      now: () => Date.now(),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (handle) => window.clearTimeout(handle as number),
      visible: () => document.visibilityState === "visible",
      onChange: (next) => setView({ room: next.room, offsetMs: next.offsetMs, status: next.status }),
    });
    feedRef.current = feed;
    const onVisibility = () => feed.setVisible(document.visibilityState === "visible");
    const onOnline = () => feed.refresh();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    feed.start();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      feed.stop();
      if (feedRef.current === feed) feedRef.current = null;
    };
  }, [id]);
  return { ...view, feed: feedRef };
}

/** The device time in ms, ticking every `ms` while the page is in front. The clock itself is worked out from SERVER time (clockSecondsLeft). */
export function useTicker(ms: number, on = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return undefined;
    const tick = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    tick();
    const idle = window.setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(idle);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [ms, on]);
  return now;
}

const DESK_QUERY = "(min-width: 1440px)";

function subscribeDesk(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(DESK_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

/** True from 1440px: the same width at which DeskColumns turns into two columns, so the draft shows the board beside the players. */
export function useDeskWide(): boolean {
  return useSyncExternalStore(
    subscribeDesk,
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(DESK_QUERY).matches,
    () => false,
  );
}
