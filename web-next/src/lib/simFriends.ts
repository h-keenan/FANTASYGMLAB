// Twin file: web-next/src/lib/simFriends.ts and mobile/src/lib/simFriends.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The friends list of Fantasy Sim (server: modules/sim/friends*.py, docs/fantasy-sim-api.md "Friends"): the answer types, every word the
// Friends page, the add-by-link page and the "Invite friends" sheet show, and the small pure rules around them (is the feature off, which
// button a person gets, how an invite sheet selection works). No React, no network. People are only ever a username and a crest seed.
import { SHARE_SITE_URL } from "./shareLinks.ts";

// ----------------------------------------------------------------------------------------------------------- types

export interface FriendsEnvelope {
  ok: boolean;
  reason: string;
  message?: string;
}

export interface FriendPerson {
  username: string;
  crest_seed: string;
  sub?: string;
}

export type FriendState = "none" | "friends" | "requested" | "requested_you" | "you";

export interface FriendFound {
  username: string;
  crest_seed: string;
  state: FriendState;
}

export interface FriendListRow extends FriendPerson {
  leagues_together?: number;
}

export interface FriendLeagueInvite extends FriendPerson {
  league: { name: string; code: string; seats_total: number; seats_filled: number; seats_open: number };
}

export interface FriendsPageData {
  requests_in: FriendPerson[];
  requests_out: FriendPerson[];
  league_invites: FriendLeagueInvite[];
  friends: { items: FriendListRow[]; total: number; page: number; page_size: number; has_more: boolean; max: number };
  link: { token: string; path: string };
  allow_requests: boolean;
  badge: number;
  limits?: { max_friends: number; max_requests: number };
}

export type FriendsPageResponse = FriendsEnvelope & Partial<FriendsPageData>;
export type FriendsCountResponse = FriendsEnvelope & { count?: number; requests?: number; league_invites?: number; chat_unread?: number; total?: number };
export type FriendFindResponse = FriendsEnvelope & { person?: FriendFound };
export type FriendSendResponse = FriendsEnvelope & { state?: FriendState; duplicate?: boolean };
export type FriendSuggestionsResponse = FriendsEnvelope & { suggestions?: FriendListRow[] };
export type FriendLinkResponse = FriendsEnvelope & { person?: FriendFound; link?: { token: string; path: string } };

export type InviteState = "can_invite" | "invited" | "in";

export interface InviteSheetFriend extends FriendPerson {
  state: InviteState;
}

export interface InviteSheetData {
  lobby: { name: string; code: string; seats_total: number; seats_filled: number; seats_open: number };
  friends: InviteSheetFriend[];
  suggestions?: FriendListRow[];
}

export type InviteSheetResponse = FriendsEnvelope & Partial<InviteSheetData>;
export type InviteResultKind = "invited" | "already_in" | "already_invited" | "league_full" | "not_allowed";
export type InviteSendResponse = FriendsEnvelope & { results?: { username: string; result: InviteResultKind }[]; invited?: number; lobby?: InviteSheetData["lobby"] };

// ----------------------------------------------------------------------------------------------------------- off, age, names

/** The Friends feature is not there: a 404 (flag off) or the tables are missing. Nothing about friends is drawn then. */
export function friendsOff(res: { ok?: boolean; reason?: string } | null | undefined): boolean {
  return !!res && res.ok === false && res.reason === "friends_unavailable";
}

export function friendsErrorOff(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { status?: number }).status === 404;
}

/** What the page read means for the screen. */
export type FriendsGate = "ready" | "off" | "age" | "under_13" | "failed";

export function friendsGate(res: FriendsPageResponse | null | undefined): FriendsGate {
  if (!res) return "failed";
  if (friendsOff(res)) return "off";
  if (res.ok) return "ready";
  if (res.reason === "age_needed") return "age";
  if (res.reason === "under_13") return "under_13";
  return "failed";
}

/** A name as typed: no @, no spaces around it, any case. */
export function friendNameInput(raw: string): string {
  return raw.trim().replace(/^@+/, "").trim();
}

export function friendHandle(username: string): string {
  return `@${username}`;
}

/** The crest letter of a person: the first letter of the username (the crest itself is drawn from the crest seed). */
export function friendCrestLetter(username: string): string {
  const c = friendNameInput(username).charAt(0);
  return c ? c.toUpperCase() : "?";
}

// ----------------------------------------------------------------------------------------------------------- words

export const FRIENDS_TITLE = "Friends";
/** The title of the page that holds the Friends tab (route /friends). */
export const SOCIAL_PAGE_TITLE = "Social";
export const FRIENDS_ICON_LABEL = "Friends";
export const FRIENDS_FIND_LABEL = "Find by username";
export const FRIENDS_FIND_BUTTON = "Find";
export const FRIENDS_SHARE_LABEL = "Share my friend link";
export const FRIENDS_REQUESTS = "Requests";
export const FRIENDS_INVITES = "League invites";
export const FRIENDS_LIST = "Friends";
export const FRIENDS_SENT = "Requests I sent";
export const FRIENDS_SUGGESTED = "People you may know";
export const FRIENDS_ALLOW_LABEL = "Allow friend requests";
export const FRIENDS_ALLOW_ON = "People can find you by username and send a request.";
export const FRIENDS_ALLOW_OFF = "Nobody new can find you. Your friends and requests stay.";
export const FRIENDS_LINK_TITLE = "Your friend link";
export const FRIENDS_LINK_NOTE = "Anyone with this link can add you as a friend.";
export const FRIENDS_LINK_RESET = "Make a new link";
export const FRIENDS_LINK_RESET_NOTE = "The old link stops working.";
export const FRIENDS_LINK_COPIED = "Link copied";
export const FRIENDS_LINK_SHARE_TEXT = "Add me as a friend on Fantasy Sim";
export const FRIENDS_EMPTY_TITLE = "No friends yet";
export const FRIENDS_EMPTY_BODY = "Find a friend by username, or share your link.";
export const FRIENDS_LOAD_ERROR = "We could not load your friends.";
export const FRIENDS_RETRY = "Try again";
export const FRIENDS_UNDER_13 = "Friends are for players 13 and older.";
export const FRIENDS_ACCEPT = "Accept";
export const FRIENDS_DECLINE = "Decline";
export const FRIENDS_CANCEL = "Cancel";
export const FRIENDS_VIEW = "View";
export const FRIENDS_ADD = "Add";
export const FRIENDS_REMOVE = "Remove friend";
export const FRIENDS_BLOCK = "Block";
export const FRIENDS_REMOVE_PROMPT = "Remove this friend?";
export const FRIENDS_BLOCK_PROMPT = "Block this person? They are removed from your friends and cannot find you.";
export const FRIENDS_KEEP = "Keep";
export const FRIENDS_ACTION_FAILED = "That did not go through. Try again.";
export const FRIENDS_SEE_MORE = "Show more";
export const FRIENDS_NAME_PLACEHOLDER = "username";
export const FRIENDS_SAVE_AND_ADD = "Save and add friends";

export const FRIEND_ADD_TITLE = "Add a friend";
export const FRIEND_ADD_SIGNED_OUT = "Someone shared a friend link with you. Sign in or make an account to see who and add them.";
export const FRIEND_ADD_SIGN_IN = "Sign in or create an account";
export const FRIEND_ADD_BUTTON = "Add as friend";
export const FRIEND_ADD_DONE = "You are friends";
export const FRIEND_ADD_OPEN = "Open friends";
export const FRIEND_ADD_BAD_LINK = "This link does not work any more. Ask your friend for a new one.";

export const INVITE_TITLE = "Invite friends";
export const INVITE_BUTTON = "Invite friends";
export const INVITE_SHARE_LINK = "Share a link instead";
export const INVITE_NONE_BODY = "None of your friends can be invited right now.";
export const INVITE_LOAD_ERROR = "We could not load your friends.";
export const INVITE_IN = "In";
export const INVITE_INVITED = "Invited";

export function friendsLeaguesTogether(n: number | undefined): string {
  if (!n) return "";
  return n === 1 ? "In 1 league with you" : `In ${n} leagues with you`;
}

/** The line under a person: the server writes it (leagues together, a rank) from data both people see. */
export function friendSubLine(p: { sub?: string; leagues_together?: number }): string {
  return p.sub || friendsLeaguesTogether(p.leagues_together);
}

/** "2 seats open" / "1 seat open" / "No seats open". */
export function inviteSeatsLine(open: number): string {
  if (open <= 0) return "No seats open";
  return open === 1 ? "1 seat open" : `${open} seats open`;
}

export function friendsTotalLine(total: number): string {
  return total > 0 ? String(total) : "";
}

/** The number on the people icon: nothing at zero, "9+" past nine. */
export function friendsCountLabel(count: number | null | undefined): string {
  const n = Math.floor(count ?? 0);
  if (n <= 0) return "";
  return n > 9 ? "9+" : String(n);
}

export function friendsIconLabel(count: number | null | undefined): string {
  const n = Math.floor(count ?? 0);
  if (n <= 0) return FRIENDS_ICON_LABEL;
  return `${FRIENDS_ICON_LABEL}, ${n} waiting`;
}

const REASON_TEXT: Record<string, string> = {
  user_not_found: "We could not find that username.",
  cannot_add_self: "That is your own username.",
  already_friends: "You are already friends.",
  too_many_requests: "You have too many requests waiting. Cancel one first.",
  friends_full: "Your friends list is full.",
  friends_full_them: "Their friends list is full.",
  rate_limited: "You are going too fast. Wait a minute and try again.",
  request_not_found: "That request is gone.",
  not_friends: "You are not friends.",
  link_not_found: FRIEND_ADD_BAD_LINK,
  needs_username: "Pick a username first.",
  age_needed: "Tell us when you were born first.",
  under_13: FRIENDS_UNDER_13,
  lobby_not_found: "We could not find that league.",
  league_started: "That league has already started.",
  league_full: "That league is full.",
};

/** The words for a reason; the server's own message wins when it sent one. */
export function friendReasonText(reason: string | undefined, message?: string): string {
  if (message) return message;
  return (reason && REASON_TEXT[reason]) || FRIENDS_ACTION_FAILED;
}

// ----------------------------------------------------------------------------------------------------------- the find result

export interface FriendFindAction {
  /** The button label; empty when there is no button. */
  label: string;
  /** What the button does. */
  kind: "send" | "accept" | "none";
  /** The line under the name. */
  line: string;
}

/** Which button a found person gets, from the state the server answered. */
export function friendFindAction(state: FriendState): FriendFindAction {
  switch (state) {
    case "friends":
      return { label: "", kind: "none", line: "Already friends" };
    case "requested":
      return { label: "", kind: "none", line: "Request sent" };
    case "requested_you":
      return { label: FRIENDS_ACCEPT, kind: "accept", line: "Asked to be your friend" };
    case "you":
      return { label: "", kind: "none", line: "That is you" };
    default:
      return { label: FRIENDS_ADD, kind: "send", line: "" };
  }
}

// ----------------------------------------------------------------------------------------------------------- the link

export const FRIEND_LINK_PATH_PREFIX = "/friends/add/";

export function friendAddPath(token: string): string {
  return `${FRIEND_LINK_PATH_PREFIX}${encodeURIComponent(token)}`;
}

/** The whole shareable address of a link path the server made (`/friends/add/<token>`). */
export function friendLinkUrl(path: string): string {
  return `${SHARE_SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function friendTokenValid(token: string | null | undefined): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

/** The token of a friend link in a web address or an app link (`fantasygmlab://friends/add/<token>`), or null. */
export function friendTokenFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /(?:^|\/)friends\/add\/([A-Za-z0-9_-]{16,64})(?:[/?#]|$)/.exec(url);
  return match ? match[1]! : null;
}

// ----------------------------------------------------------------------------------------------------------- the invite sheet

export interface InviteSelection {
  picked: string[];
}

export function inviteSelectable(f: Pick<InviteSheetFriend, "state">): boolean {
  return f.state === "can_invite";
}

/** The people who can be picked, in sheet order: those who can be invited first, then invited, then in (the server already sorts "in" last). */
export function inviteSorted(friends: InviteSheetFriend[]): InviteSheetFriend[] {
  const rank = (f: InviteSheetFriend) => (f.state === "can_invite" ? 0 : f.state === "invited" ? 1 : 2);
  return friends.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i).map((x) => x.f);
}

/** Picks or un-picks one person; people who cannot be invited are never picked; at most 20 at once (the server's limit per send). */
export function inviteToggle(picked: string[], friend: InviteSheetFriend): string[] {
  if (!inviteSelectable(friend)) return picked;
  if (picked.includes(friend.username)) return picked.filter((u) => u !== friend.username);
  if (picked.length >= 20) return picked;
  return [...picked, friend.username];
}

export function inviteSendLabel(count: number): string {
  if (count <= 0) return "Pick friends to invite";
  return count === 1 ? "Send 1 invite" : `Send ${count} invites`;
}

/** Applies the server's per person results to the sheet: invited and already invited read as invited, already in as in. */
export function inviteApplyResults(friends: InviteSheetFriend[], results: { username: string; result: InviteResultKind }[]): InviteSheetFriend[] {
  const by = new Map(results.map((r) => [r.username, r.result]));
  return friends.map((f) => {
    const r = by.get(f.username);
    if (r === "invited" || r === "already_invited") return { ...f, state: "invited" as const, sub: f.sub };
    if (r === "already_in") return { ...f, state: "in" as const, sub: "Already in this league" };
    return f;
  });
}

/** One plain line about what did not go through, or "" when everything did. */
export function inviteProblemLine(results: { username: string; result: InviteResultKind }[]): string {
  const full = results.some((r) => r.result === "league_full");
  const notAllowed = results.filter((r) => r.result === "not_allowed").length;
  if (full) return "The league filled up before every invite went out.";
  if (notAllowed > 0) return notAllowed === 1 ? "One person could not be invited." : `${notAllowed} people could not be invited.`;
  return "";
}

/** The seats still open after an invite round (invites do not take a seat, so this is the server's lobby number). */
export function inviteSheetSub(data: InviteSheetData | null | undefined): string {
  return data ? inviteSeatsLine(data.lobby.seats_open) : "";
}

// ----------------------------------------------------------------------------------------------------------- the add-by-link page

export type FriendLinkView = "ready" | "gone" | "off" | "self" | "already" | "requested" | "age" | "under_13" | "failed";

/** What the add-by-link page shows for the answer of `GET /friends/link/<token>`. */
export function friendLinkView(res: FriendLinkResponse | null | undefined): FriendLinkView {
  if (!res) return "failed";
  if (friendsOff(res)) return "off";
  if (!res.ok) {
    if (res.reason === "link_not_found") return "gone";
    if (res.reason === "age_needed") return "age";
    if (res.reason === "under_13") return "under_13";
    return "failed";
  }
  const state = res.person?.state;
  if (!res.person) return "gone";
  if (state === "you") return "self";
  if (state === "friends") return "already";
  if (state === "requested") return "requested";
  return "ready";
}
