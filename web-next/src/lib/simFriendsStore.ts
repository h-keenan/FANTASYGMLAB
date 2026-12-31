// Twin file: web-next/src/lib/simFriendsStore.ts and mobile/src/lib/simFriendsStore.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The state of the Friends page as a small store, so the website and the app behave the same: one read for the page, then every action
// (find, ask, accept, decline, cancel, remove, block, the switch, the link) is optimistic where it can be, goes out once per tap, and goes
// back with one plain line when the server says no. No React, no network of its own: the caller passes the calls in.
import { createSingleFlight } from "./latestRequest.ts";
import { createCommandIds } from "./simLeagues.ts";
import { simErrorText } from "./simErrorText.ts";
import {
  FRIENDS_ACTION_FAILED,
  FRIENDS_LOAD_ERROR,
  friendNameInput,
  friendReasonText,
  friendsErrorOff,
  friendsGate,
  type FriendFindResponse,
  type FriendFound,
  type FriendsEnvelope,
  type FriendListRow,
  type FriendLeagueInvite,
  type FriendPerson,
  type FriendSendResponse,
  type FriendSuggestionsResponse,
  type FriendsPageData,
  type FriendsPageResponse,
} from "./simFriends.ts";

export type FriendsPhase = "loading" | "ready" | "off" | "age" | "under_13" | "error";

export interface FriendsCalls {
  page: (page: number) => Promise<FriendsPageResponse>;
  suggestions: () => Promise<FriendSuggestionsResponse>;
  find: (username: string) => Promise<FriendFindResponse>;
  send: (username: string, commandId: string) => Promise<FriendSendResponse>;
  accept: (username: string) => Promise<FriendSendResponse>;
  decline: (username: string) => Promise<FriendsEnvelope>;
  /** Turn a league invite down by its code. Quiet: the inviter is not told. */
  declineInvite: (code: string) => Promise<FriendsEnvelope>;
  cancel: (username: string) => Promise<FriendsEnvelope>;
  remove: (username: string) => Promise<FriendsEnvelope>;
  block: (username: string) => Promise<FriendsEnvelope>;
  settings: (allow: boolean) => Promise<FriendsEnvelope & { allow_requests?: boolean }>;
  resetLink: () => Promise<FriendsEnvelope & { link?: { token: string; path: string } }>;
  hide: (username: string) => Promise<FriendsEnvelope>;
  age: (body: { birth_month: number; birth_year: number }) => Promise<FriendsEnvelope>;
}

export interface FriendFindState {
  status: "idle" | "busy" | "found" | "error";
  query: string;
  person: FriendFound | null;
  message: string;
}

export interface FriendsSnapshot {
  phase: FriendsPhase;
  error: string;
  data: FriendsPageData | null;
  suggestions: FriendListRow[];
  find: FriendFindState;
  /** Usernames with an action in flight ("link" and "settings" for those two). */
  busy: string[];
  /** The last action that did not go through, in words; cleared by the next action. */
  notice: string;
  ageError: string;
}

const IDLE_FIND: FriendFindState = { status: "idle", query: "", person: null, message: "" };

function dropName<T extends { username: string }>(rows: T[], username: string): T[] {
  return rows.filter((r) => r.username.toLowerCase() !== username.toLowerCase());
}

function asData(res: FriendsPageResponse): FriendsPageData {
  return {
    requests_in: res.requests_in ?? [],
    requests_out: res.requests_out ?? [],
    league_invites: res.league_invites ?? [],
    friends: res.friends ?? { items: [], total: 0, page: 1, page_size: 25, has_more: false, max: 200 },
    link: res.link ?? { token: "", path: "" },
    allow_requests: res.allow_requests !== false,
    badge: res.badge ?? 0,
    limits: res.limits,
  };
}

export function createFriendsStore(calls: FriendsCalls, ids = createCommandIds()) {
  let snap: FriendsSnapshot = { phase: "loading", error: "", data: null, suggestions: [], find: IDLE_FIND, busy: [], notice: "", ageError: "" };
  const listeners = new Set<() => void>();
  const flights = new Map<string, ReturnType<typeof createSingleFlight>>();
  let loadSeq = 0;

  const set = (next: Partial<FriendsSnapshot>) => {
    snap = { ...snap, ...next };
    listeners.forEach((l) => l());
  };
  const flight = (key: string) => {
    let f = flights.get(key);
    if (!f) {
      f = createSingleFlight();
      flights.set(key, f);
    }
    return f;
  };
  const setBusy = (key: string, on: boolean) => set({ busy: on ? [...snap.busy.filter((k) => k !== key), key] : snap.busy.filter((k) => k !== key) });
  const patch = (fn: (d: FriendsPageData) => FriendsPageData) => {
    if (snap.data) set({ data: fn(snap.data) });
  };

  async function loadSuggestions() {
    try {
      const res = await calls.suggestions();
      if (res.ok) set({ suggestions: res.suggestions ?? [] });
    } catch {
      // Suggestions are a bonus: no suggestions on a failed read, never an error on the page.
    }
  }

  async function load(): Promise<void> {
    const mine = ++loadSeq;
    if (!snap.data) set({ phase: "loading", error: "" });
    try {
      const res = await calls.page(1);
      if (mine !== loadSeq) return;
      const gate = friendsGate(res);
      if (gate === "ready") {
        set({ phase: "ready", data: asData(res), error: "" });
        void loadSuggestions();
      } else if (gate === "off") set({ phase: "off" });
      else if (gate === "age") set({ phase: "age" });
      else if (gate === "under_13") set({ phase: "under_13" });
      else if (snap.data) set({ notice: FRIENDS_LOAD_ERROR });
      else set({ phase: "error", error: res.message || FRIENDS_LOAD_ERROR });
    } catch (e) {
      if (mine !== loadSeq) return;
      if (friendsErrorOff(e)) set({ phase: "off" });
      else if (snap.data) set({ notice: simErrorText(e, FRIENDS_LOAD_ERROR) });
      else set({ phase: "error", error: simErrorText(e, FRIENDS_LOAD_ERROR) });
    }
  }

  /** The next page of friends, added under the ones on screen. */
  async function loadMore(): Promise<boolean> {
    const d = snap.data;
    if (!d || !d.friends.has_more) return false;
    const f = flight("more");
    const out = f.run(async () => {
      set({ notice: "" });
      setBusy("more", true);
      try {
        const res = await calls.page(d.friends.page + 1);
        if (!res.ok || !res.friends) {
          set({ notice: friendReasonText(res.reason, res.message) });
          return false;
        }
        const next = res.friends;
        patch((cur) => {
          const seen = new Set(cur.friends.items.map((r) => r.username.toLowerCase()));
          return { ...cur, friends: { ...next, items: [...cur.friends.items, ...next.items.filter((r) => !seen.has(r.username.toLowerCase()))], total: Math.max(next.total, cur.friends.total) } };
        });
        return true;
      } catch (e) {
        set({ notice: simErrorText(e, FRIENDS_ACTION_FAILED) });
        return false;
      } finally {
        setBusy("more", false);
      }
    });
    return (await out) ?? false;
  }

  /** The one shape of every write: one at a time per key, an optimistic change first, back to what was on screen when it fails. */
  async function act<T extends FriendsEnvelope>(key: string, optimistic: () => void, call: () => Promise<T>, done?: (res: T) => void): Promise<boolean> {
    const f = flight(key);
    if (f.pending) return false;
    const before = snap.data;
    const run = f.run(async () => {
      set({ notice: "" });
      setBusy(key, true);
      optimistic();
      try {
        const res = await call();
        if (!res.ok) {
          set({ data: before, notice: friendReasonText(res.reason, res.message) });
          return false;
        }
        done?.(res);
        return true;
      } catch (e) {
        set({ data: before, notice: simErrorText(e, FRIENDS_ACTION_FAILED) });
        return false;
      } finally {
        setBusy(key, false);
      }
    });
    return (await run) ?? false;
  }

  return {
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    getSnapshot: () => snap,
    load,
    loadMore,

    async submitAge(body: { birth_month: number; birth_year: number }): Promise<boolean> {
      const f = flight("age");
      const out = f.run(async () => {
        set({ ageError: "" });
        try {
          const res = await calls.age(body);
          if (res.ok) {
            await load();
            return true;
          }
          if (res.reason === "under_13") set({ phase: "under_13" });
          else set({ ageError: friendReasonText(res.reason, res.message) });
          return false;
        } catch (e) {
          set({ ageError: simErrorText(e, FRIENDS_ACTION_FAILED) });
          return false;
        }
      });
      return (await out) ?? false;
    },

    /** Looks one exact username up. Only the newest lookup is kept. */
    async find(raw: string): Promise<void> {
      const username = friendNameInput(raw);
      if (!username) {
        set({ find: IDLE_FIND });
        return;
      }
      const f = flight("find");
      await f.run(async () => {
        set({ find: { status: "busy", query: username, person: null, message: "" } });
        try {
          const res = await calls.find(username);
          if (res.ok && res.person) set({ find: { status: "found", query: username, person: res.person, message: "" } });
          else set({ find: { status: "error", query: username, person: null, message: friendReasonText(res.reason, res.message) } });
        } catch (e) {
          set({ find: { status: "error", query: username, person: null, message: simErrorText(e, FRIENDS_ACTION_FAILED) } });
        }
      });
    },
    clearFind: () => set({ find: IDLE_FIND }),

    /** Asks a person to be a friend. They come back as "requested" (sent) or as a friend when they had asked you too. */
    async send(person: FriendPerson): Promise<boolean> {
      const intent = `send:${person.username.toLowerCase()}`;
      const ok = await act(
        intent,
        () => {
          patch((d) => ({ ...d, requests_out: [...dropName(d.requests_out, person.username), { username: person.username, crest_seed: person.crest_seed, sub: person.sub }] }));
          if (snap.find.person?.username === person.username) set({ find: { ...snap.find, person: { ...snap.find.person, state: "requested" } } });
        },
        () => calls.send(person.username, ids.idFor(intent)),
        (res) => {
          if (res.state === "friends") void load();
        },
      );
      if (ok) ids.settle(intent);
      else if (snap.find.person?.username === person.username && snap.find.person.state === "requested") set({ find: { ...snap.find, person: { ...snap.find.person, state: "none" } } });
      set({ suggestions: dropName(snap.suggestions, person.username) });
      return ok;
    },

    async accept(person: FriendPerson): Promise<boolean> {
      const ok = await act(
        `accept:${person.username.toLowerCase()}`,
        () =>
          patch((d) => ({
            ...d,
            requests_in: dropName(d.requests_in, person.username),
            league_invites: d.league_invites,
            friends: { ...d.friends, items: [{ username: person.username, crest_seed: person.crest_seed, sub: person.sub }, ...dropName(d.friends.items, person.username)], total: d.friends.total + 1 },
            badge: Math.max(0, d.badge - 1),
          })),
        () => calls.accept(person.username),
      );
      if (ok && snap.find.person?.username === person.username) set({ find: { ...snap.find, person: { ...snap.find.person, state: "friends" } } });
      return ok;
    },

    decline: (person: FriendPerson) =>
      act(
        `decline:${person.username.toLowerCase()}`,
        () => patch((d) => ({ ...d, requests_in: dropName(d.requests_in, person.username), badge: Math.max(0, d.badge - 1) })),
        () => calls.decline(person.username),
      ),

    declineInvite: (invite: FriendLeagueInvite) =>
      act(
        `decline-invite:${invite.league.code}`,
        () => patch((d) => ({ ...d, league_invites: d.league_invites.filter((i) => i.league.code !== invite.league.code), badge: Math.max(0, d.badge - 1) })),
        () => calls.declineInvite(invite.league.code),
      ),

    cancel: (person: FriendPerson) =>
      act(
        `cancel:${person.username.toLowerCase()}`,
        () => patch((d) => ({ ...d, requests_out: dropName(d.requests_out, person.username) })),
        () => calls.cancel(person.username),
      ),

    remove: (person: FriendPerson) =>
      act(
        `remove:${person.username.toLowerCase()}`,
        () => patch((d) => ({ ...d, friends: { ...d.friends, items: dropName(d.friends.items, person.username), total: Math.max(0, d.friends.total - 1) } })),
        () => calls.remove(person.username),
      ),

    /** Blocking ends the friendship, requests and league invites both ways. */
    block: (person: FriendPerson) =>
      act(
        `block:${person.username.toLowerCase()}`,
        () =>
          patch((d) => ({
            ...d,
            requests_in: dropName(d.requests_in, person.username),
            requests_out: dropName(d.requests_out, person.username),
            league_invites: dropName(d.league_invites, person.username),
            friends: { ...d.friends, items: dropName(d.friends.items, person.username), total: d.friends.items.some((r) => r.username.toLowerCase() === person.username.toLowerCase()) ? Math.max(0, d.friends.total - 1) : d.friends.total },
          })),
        () => calls.block(person.username),
      ),

    hideSuggestion: async (person: FriendPerson): Promise<boolean> => {
      const before = snap.suggestions;
      const ok = await act(
        `hide:${person.username.toLowerCase()}`,
        () => set({ suggestions: dropName(snap.suggestions, person.username) }),
        () => calls.hide(person.username),
      );
      if (!ok) set({ suggestions: before });
      return ok;
    },

    setAllowRequests: (allow: boolean) =>
      act(
        "settings",
        () => patch((d) => ({ ...d, allow_requests: allow })),
        () => calls.settings(allow),
      ),

    /** A new link. Not optimistic: the old one keeps showing until the new one is here. */
    resetLink: () =>
      act(
        "link",
        () => undefined,
        () => calls.resetLink(),
        (res) => {
          if (res.link) patch((d) => ({ ...d, link: res.link! }));
        },
      ),

    clearNotice: () => set({ notice: "" }),
  };
}

export type FriendsStore = ReturnType<typeof createFriendsStore>;
