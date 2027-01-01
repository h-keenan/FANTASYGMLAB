"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { accountEpoch, registerAccountCacheReset, subscribeAccountEpoch } from "@/lib/accountCaches";
import { api } from "@/lib/api";
import { createDeskStore, type DeskState, type DeskStore } from "@/lib/deskStore";

/**
 * The website's one Desk store: the app's own lib/deskStore.ts (check-off queue, "404 means this part does not exist") over the web
 * api. It lives only in memory (no storage), so a reload reads the list again, and it is emptied when the account changes.
 */
let store: DeskStore | null = null;
function deskStore(): DeskStore {
  if (!store) {
    const memory = { get: async () => null, set: async () => {} };
    store = createDeskStore({
      fetchGlance: () => api.getLeaguesGlance(),
      fetchMoves: () => api.getDeskMoves(),
      fetchLive: () => api.getDeskLive(),
      postDone: (moveId, done) => api.postDeskMoveDone(moveId, done),
      storage: memory,
    });
    registerAccountCacheReset(() => store?.reset());
  }
  return store;
}

/** The Moves read: `state` is the store's answer, `toggle` checks a move off (or back on) and says whether the server kept it. */
export function useDeskMoves(enabled: boolean): { state: DeskState; reload: () => void; toggle: (moveId: string, done: boolean) => Promise<boolean> } {
  const s = deskStore();
  const state = useSyncExternalStore(s.subscribe, s.getState, s.getState);
  const epoch = useSyncExternalStore(subscribeAccountEpoch, accountEpoch, accountEpoch);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (enabled) void s.refresh(["moves"]);
  }, [s, enabled, epoch, attempt]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const toggle = useCallback((moveId: string, done: boolean) => s.setMoveDone(moveId, done), [s]);
  return { state, reload, toggle };
}
