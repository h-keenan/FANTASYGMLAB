import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { api } from '../../lib/api';
import { createFriendsStore } from '../../lib/simFriendsStore';
import { friendsErrorOff, friendsOff, type FriendsCountResponse } from '../../lib/simFriends';
import { socialCountsFrom } from '../../lib/simSocial';

/** The Friends page as a hook: the store from lib/simFriendsStore.ts wired to the API, read once when the screen opens. Web twin: useFriends.ts. */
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
  return { store, snap };
}

export type FriendsCountState = { status: 'pending' | 'off' | 'on'; count: number; /** Unread chat messages. */ chatUnread: number; /** Requests, league invites and unread chat: the one number on the header icon. */ total: number };

const PENDING: FriendsCountState = { status: 'pending', count: 0, chatUnread: 0, total: 0 };
const OFF: FriendsCountState = { status: 'off', count: 0, chatUnread: 0, total: 0 };

function onState(res: FriendsCountResponse): FriendsCountState {
  const c = socialCountsFrom(res);
  return { status: 'on', count: c.count, chatUnread: c.chat_unread, total: c.total };
}

// Several places ask at the same moment (the phone header and the wide header both mount the icon): they share one request for a few seconds.
let recent: { at: number; call: Promise<FriendsCountResponse> } | null = null;
/** For tests: forget the shared read. */
export function resetSharedCount(): void {
  recent = null;
}

function sharedCount(): Promise<FriendsCountResponse> {
  const now = Date.now();
  if (recent && now - recent.at < 3000) return recent.call;
  const call = api.getFriendsCount();
  recent = { at: now, call };
  call.catch(() => {
    if (recent?.call === call) recent = null;
  });
  return call;
}

/**
 * The number on the people icon (GET /friends/count). Nothing is drawn until it answers; a 404, `friends_unavailable` or any failure means
 * no icon at all, never an error. It reads again when the app comes back to the front.
 */
export function useFriendsCount(enabled = true): FriendsCountState & { reload: () => void } {
  const [state, setState] = useState<FriendsCountState>(PENDING);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const read = (res: FriendsCountResponse | undefined) => {
      if (!live) return;
      if (!res) setState(OFF);
      else if (res.ok) setState(onState(res));
      else if (friendsOff(res)) setState(OFF);
      else setState((s) => (s.status === 'on' ? s : OFF));
    };
    Promise.resolve()
      .then(() => sharedCount())
      .then(read, (e: unknown) => {
        if (live) setState((s) => (s.status === 'on' && !friendsErrorOff(e) ? s : OFF));
      });
    return () => {
      live = false;
    };
  }, [tick, enabled]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') setTick((n) => n + 1);
    });
    return () => sub.remove();
  }, []);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { ...state, reload };
}
