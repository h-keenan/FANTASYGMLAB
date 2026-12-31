"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { api } from "@/lib/api";
import { createFriendsStore } from "@/lib/simFriendsStore";
import { subscribeAccountEpoch, accountEpoch } from "@/lib/accountCaches";
import { friendsCountState, publishFriendsBadge, loadFriendsCount, resetFriendsCountStore, subscribeFriendsCount, type FriendsCountState } from "@/lib/friendsCountStore";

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
      declineInvite: (code) => api.declineFriendInvite(code),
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
  // The header icon follows what the list just learned (an accepted or declined request) without asking again.
  const badge = snap.data?.badge;
  useEffect(() => {
    if (badge !== undefined) publishFriendsBadge(badge);
  }, [badge]);
  return { store, snap };
}

export type { FriendsCountState } from "@/lib/friendsCountStore";

/** For tests: forget the shared read and the count. */
export function resetSharedCount(): void {
  resetFriendsCountStore();
}

/**
 * The number on the people icon (GET /friends/count, kept in lib/friendsCountStore.ts so the Friends and Chats lists can move it). Nothing is
 * drawn until it answers. `off` (a 404 or `friends_unavailable`) means friends is switched off; `failed` means the read did not go through:
 * the icon is hidden for both, but only `off` takes the Friends and Chats tabs away. It reads again when the tab comes back to the front.
 */
export function useFriendsCount(enabled = true): FriendsCountState & { reload: () => void } {
  const state = useSyncExternalStore(subscribeFriendsCount, friendsCountState, friendsCountState);
  const epoch = useSyncExternalStore(subscribeAccountEpoch, accountEpoch, accountEpoch);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (enabled) void loadFriendsCount(() => api.getFriendsCount());
  }, [tick, enabled, epoch]);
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
