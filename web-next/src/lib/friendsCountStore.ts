// Twin file: web-next/src/lib/friendsCountStore.ts and mobile/src/lib/friendsCountStore.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The one number on the header people icon, shared by everything that knows it. The header icon, the Social page and the lobby read it
// (GET /friends/count); the Friends list and the Chats list publish what they just learned, so the icon follows an accepted request
// or a read chat without a new request. Module level on purpose (the header and the page live in different branches of the tree), and
// emptied when the signed-in account changes.
import { accountEpoch, registerAccountCacheReset } from "./accountCaches.ts";
import { friendsErrorOff, friendsOff, type FriendsCountResponse } from "./simFriends.ts";
import { socialCountsFrom } from "./simSocial.ts";

/**
 * pending: nothing answered yet. on: a count. off: friends is switched off (a 404 or `friends_unavailable`): no Friends or Chats at all.
 * failed: the read did not go through (network, 5xx): friends may well be on, so only the icon stays hidden and each page decides.
 */
export type FriendsCountState = {
  status: "pending" | "off" | "failed" | "on";
  count: number;
  /** Unread chat messages. */
  chatUnread: number;
  /** Requests, league invites and unread chat: the one number on the header icon. */
  total: number;
};

const PENDING: FriendsCountState = { status: "pending", count: 0, chatUnread: 0, total: 0 };
const OFF: FriendsCountState = { status: "off", count: 0, chatUnread: 0, total: 0 };
const FAILED: FriendsCountState = { status: "failed", count: 0, chatUnread: 0, total: 0 };

let state: FriendsCountState = PENDING;
const listeners = new Set<() => void>();

function put(next: FriendsCountState): void {
  if (next.status === state.status && next.count === state.count && next.chatUnread === state.chatUnread && next.total === state.total) return;
  state = next;
  listeners.forEach((l) => l());
}

export function friendsCountState(): FriendsCountState {
  return state;
}

export function subscribeFriendsCount(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function whole(n: number): number {
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** The Friends list knows how many requests and league invites wait. Only moves a count that is already on screen. */
export function publishFriendsBadge(count: number): void {
  if (state.status !== "on") return;
  const c = whole(count);
  put({ ...state, count: c, total: whole(state.total - state.count + c) });
}

/** The Chats list knows how many messages are unread. Only moves a count that is already on screen. */
export function publishChatUnread(unread: number): void {
  if (state.status !== "on") return;
  const u = whole(unread);
  put({ ...state, chatUnread: u, total: whole(state.total - state.chatUnread + u) });
}

// Several places ask at the same moment (the phone header and the wide header both mount the icon): they share one request for a few seconds.
const SHARE_MS = 3000;
let recent: { at: number; call: Promise<FriendsCountResponse> } | null = null;

function sharedRead(read: () => Promise<FriendsCountResponse>): Promise<FriendsCountResponse> {
  const now = Date.now();
  if (recent && now - recent.at < SHARE_MS) return recent.call;
  const call = read();
  recent = { at: now, call };
  call.catch(() => {
    if (recent?.call === call) recent = null;
  });
  return call;
}

/**
 * Reads the count (shared with a read that started a moment ago) and stores the answer. Never rejects. An answer for an account that
 * has since left is dropped. A failed read never takes down a count that is already showing.
 */
export async function loadFriendsCount(read: () => Promise<FriendsCountResponse>): Promise<void> {
  const epoch = accountEpoch();
  const failed = () => put(state.status === "on" ? state : FAILED);
  try {
    const res = await sharedRead(read);
    if (epoch !== accountEpoch()) return;
    if (!res) failed();
    else if (res.ok) {
      const c = socialCountsFrom(res);
      put({ status: "on", count: c.count, chatUnread: c.chat_unread, total: c.total });
    } else if (friendsOff(res)) put(OFF);
    else failed();
  } catch (e) {
    if (epoch !== accountEpoch()) return;
    if (friendsErrorOff(e)) put(OFF);
    else failed();
  }
}

/** A chat was just read on its own page: ask for the number again, but only while the icon still counts unread messages. */
export function chatWasRead(read: () => Promise<FriendsCountResponse>): void {
  if (state.status !== "on" || state.chatUnread === 0) return;
  recent = null; // a read from before the chat was opened would bring the old number back
  void loadFriendsCount(read);
}

/** Forget everything: the account changed (registered below), and tests. */
export function resetFriendsCountStore(): void {
  recent = null;
  state = PENDING;
  listeners.forEach((l) => l());
}

registerAccountCacheReset(resetFriendsCountStore);
