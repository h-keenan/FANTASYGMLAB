"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { api } from "@/lib/api";
import { createFriendsStore } from "@/lib/simFriendsStore";
import { friendsErrorOff, friendsOff, type FriendsCountResponse } from "@/lib/simFriends";

/** The Friends page as a hook: the store from lib/simFriendsStore.ts wired to the API, read once when the page opens. */
export function useFriendsStore() {
  const [store] = useState(() =>
    createFriendsStore({
      page: (n) => api.getFriendsPage(n),
      suggestions: () => api.getFriendSuggestions(),
      find: (u) => api.findFriend(u),
      send: (u, id) => api.sendFriendRequest(u, id),
      accept: (u) => api.acceptFriendRequest(u),
      decline: (u) => api.declineFriendRequest(u),
      cancel: (u) => api.cancelFriendRequest(u),
      remove: (u) => api.removeFriend(u),
      block: (u) => api.blockFriend(u),
      settings: (allow) => api.setFriendSettings(allow),
      resetLink: () => api.resetFriendLink(),
      hide: (u) => api.hideFriendSuggestion(u),
      age: (body) => api.postFriendsAge(body),
    }),
  );
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => {
    void store.load();
  }, [store]);
  return { store, snap };
}

export type FriendsCountState = { status: "pending" | "off" | "on"; count: number };

/**
 * The number on the people icon (GET /friends/count). Nothing is drawn until it answers; a 404, `friends_unavailable` or any failure means
 * no icon at all, never an error. It reads again when the tab comes back to the front.
 */
export function useFriendsCount(enabled = true): FriendsCountState & { reload: () => void } {
  const [state, setState] = useState<FriendsCountState>({ status: "pending", count: 0 });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const read = (res: FriendsCountResponse | undefined) => {
      if (!live) return;
      if (!res) setState({ status: "off", count: 0 });
      else if (res.ok) setState({ status: "on", count: res.count ?? 0 });
      else if (friendsOff(res)) setState({ status: "off", count: 0 });
      else setState((s) => (s.status === "on" ? s : { status: "off", count: 0 }));
    };
    Promise.resolve().then(() => api.getFriendsCount()).then(read, (e: unknown) => {
      if (live) setState((s) => (s.status === "on" && !friendsErrorOff(e) ? s : { status: "off", count: 0 }));
    });
    return () => {
      live = false;
    };
  }, [tick, enabled]);
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible") setTick((n) => n + 1);
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, []);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { ...state, reload };
}
