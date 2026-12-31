// Twin file: web-next/src/lib/simSocial.ts and mobile/src/lib/simSocial.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The Social page (route /friends, app route Friends): one home for people. Three tabs (Friends, Chats, Community), the one number on the
// header people icon, the Chats tab rows and the one person card. Server: modules/sim/social_chats.py, friends_views.py, docs/fantasy-sim-api.md.
// Pure: no React, no network. "Friends" always means people; leagues played with them are "Friends leagues".
import type { FriendState } from "./simFriends.ts";

// ----------------------------------------------------------------------------------------------------------- words

export const SOCIAL_TITLE = "Social";
export const SOCIAL_NEEDS_YOU = "Needs you";
export const SOCIAL_ADD_FRIEND = "Add a friend";
export const SOCIAL_SHARE_LINK = "Share my link";
export const SOCIAL_PLAYED_WITH = "People you've played with";
export const SOCIAL_BLOCKED = "Blocked people";
export const SOCIAL_BLOCKED_NOTE = "They cannot find you or see your messages, and you do not see theirs.";
export const SOCIAL_BLOCKED_EMPTY = "You have not blocked anyone.";
export const SOCIAL_UNBLOCK = "Unblock";
export const SOCIAL_CHATS_EMPTY_TITLE = "Start a league with friends";
export const SOCIAL_CHATS_EMPTY_BODY = "Every friends league comes with its own chat.";
export const SOCIAL_CHATS_EMPTY_BUTTON = "Start a league";
export const SOCIAL_CHATS_ERROR = "We could not load your chats.";
export const SOCIAL_CHATS_OFF = "Chat is not available yet.";
export const SOCIAL_CHATS_TERMS_NOTE = "Open a chat to read the rules and join in.";
export const SOCIAL_NO_MESSAGES = "No messages yet";
export const SOCIAL_CHAT_ROUTE_NEW = "/sim-lobby/new";

export type SocialTab = "friends" | "chats" | "community";
export const SOCIAL_TAB_LABEL: Record<SocialTab, string> = { friends: "Friends", chats: "Chats", community: "Community" };

// ----------------------------------------------------------------------------------------------------------- counts

/** `GET /friends/count`: what the header icon reads. */
export interface SocialCounts {
  count: number;
  requests: number;
  league_invites: number;
  chat_unread: number;
  total: number;
}

export const NO_SOCIAL_COUNTS: SocialCounts = { count: 0, requests: 0, league_invites: 0, chat_unread: 0, total: 0 };

function whole(n: number | null | undefined): number {
  const v = Math.floor(Number(n ?? 0));
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** The counts as a server answer gave them. An older server sends no chat numbers: the total is then the requests plus invites. */
export function socialCountsFrom(res: { count?: number; requests?: number; league_invites?: number; chat_unread?: number; total?: number } | null | undefined): SocialCounts {
  const count = whole(res?.count);
  const chat = whole(res?.chat_unread);
  return { count, requests: whole(res?.requests), league_invites: whole(res?.league_invites), chat_unread: chat, total: res?.total === undefined ? count + chat : whole(res.total) };
}

/** The number on the header icon: nothing at zero, "9+" past nine. */
export function socialBadgeLabel(total: number | null | undefined): string {
  const n = whole(total);
  if (n <= 0) return "";
  return n > 9 ? "9+" : String(n);
}

export function socialIconLabel(total: number | null | undefined): string {
  const n = whole(total);
  return n <= 0 ? SOCIAL_TITLE : `${SOCIAL_TITLE}, ${n} new`;
}

/** The unread number on a chat row: nothing at zero, "99+" past 99. */
export function chatUnreadLabel(n: number | null | undefined): string {
  const v = whole(n);
  return v <= 0 ? "" : v > 99 ? "99+" : String(v);
}

// ----------------------------------------------------------------------------------------------------------- the tabs

export interface SocialTabModel {
  key: SocialTab;
  label: string;
  /** The count on the tab (Friends = requests plus league invites, Chats = unread); 0 is no badge. */
  badge: number;
}

/** The tabs: all three while friends is on, Community alone when it is off (and then the page has no tab row at all). */
export function socialTabs(friendsOn: boolean, counts: SocialCounts): SocialTabModel[] {
  if (!friendsOn) return [{ key: "community", label: SOCIAL_TAB_LABEL.community, badge: 0 }];
  return [
    { key: "friends", label: SOCIAL_TAB_LABEL.friends, badge: counts.count },
    { key: "chats", label: SOCIAL_TAB_LABEL.chats, badge: counts.chat_unread },
    { key: "community", label: SOCIAL_TAB_LABEL.community, badge: 0 },
  ];
}

/** The tab a `?tab=` value names; anything else (or a tab that is not there) is the first one. */
export function socialTabFrom(raw: string | null | undefined, friendsOn: boolean): SocialTab {
  const wanted = (raw ?? "").toLowerCase();
  const found = socialTabs(friendsOn, NO_SOCIAL_COUNTS).find((t) => t.key === wanted);
  return found ? found.key : friendsOn ? "friends" : "community";
}

/** The address of a tab: the first tab keeps the plain `/friends`. */
export function socialTabPath(tab: SocialTab): string {
  return tab === "friends" ? "/friends" : `/friends?tab=${tab}`;
}

/** The tab label with its count, as the in-page row and the pill read it ("Chats 3"). */
export function socialTabText(t: Pick<SocialTabModel, "label" | "badge">): string {
  return t.badge > 0 ? `${t.label} ${t.badge > 99 ? "99+" : t.badge}` : t.label;
}

// ----------------------------------------------------------------------------------------------------------- the Chats tab

/** One row of `GET /social/chats`. */
export interface SocialChat {
  league_id: string;
  name: string;
  /** "name: text" or "You: text"; null when there is nothing to show (no messages, or the person has not accepted the chat terms). */
  last: string | null;
  at: string;
  unread: number;
}

export interface SocialChatsData {
  chats: SocialChat[];
  unread: number;
  chat_on: boolean;
  terms_needed: boolean;
}

export type SocialChatsResponse = { ok: boolean; reason: string; message?: string } & Partial<SocialChatsData>;

/** What the Chats tab shows: loading, the list, the empty invitation, or nothing (chat is off). */
export type SocialChatsView = "list" | "empty" | "off";

export function socialChatsView(data: SocialChatsData | null | undefined): SocialChatsView {
  if (!data || !data.chat_on) return "off";
  return data.chats.length ? "list" : "empty";
}

/** The line under a chat's name. Before the terms there is no text to show, so the line says how to start. */
export function chatRowLine(row: Pick<SocialChat, "last">, termsNeeded: boolean): string {
  if (termsNeeded) return SOCIAL_CHATS_TERMS_NOTE;
  return row.last || SOCIAL_NO_MESSAGES;
}

export function chatPath(leagueId: string): string {
  return `/sim-leagues/${encodeURIComponent(leagueId)}/chat`;
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The time on a chat row: the clock today, the weekday this week, else "Dec 3". Empty for a time that does not parse. */
export function chatTimeLabel(iso: string | null | undefined, now: Date): string {
  const t = iso ? new Date(iso) : null;
  if (!t || Number.isNaN(t.getTime())) return "";
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(t)) / 86_400_000);
  if (days <= 0) {
    const h = t.getHours();
    const m = String(t.getMinutes()).padStart(2, "0");
    return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "AM" : "PM"}`;
  }
  if (days < 7) return WEEKDAY[t.getDay()]!;
  return `${MONTH[t.getMonth()]} ${t.getDate()}`;
}

/** The accessible name of a chat row. */
export function chatRowLabel(row: SocialChat, termsNeeded: boolean): string {
  const unread = whole(row.unread);
  return `${row.name}, ${chatRowLine(row, termsNeeded)}${unread ? `, ${unread} unread` : ""}`;
}

// ----------------------------------------------------------------------------------------------------------- the person card

/** `GET /friends/person`: who a tapped name is, and only what the server really knows. */
export type PersonState = FriendState | "blocked";

export interface PersonCardData {
  username: string;
  crest_seed: string;
  state: PersonState;
  facts: { leagues_together: number; seasons_played?: number };
  rank: string | null;
  public_id: string | null;
  trade_leagues: { id: string; name: string }[];
}

export type PersonCardResponse = { ok: boolean; reason: string; message?: string; person?: PersonCardData };

export const PERSON_INVITE = "Invite to a league";
export const PERSON_INVITE_SUB = "Pick one of yours";
export const PERSON_OFFER_TRADE = "Offer a trade";
export const PERSON_PROFILE = "See profile";
export const PERSON_PROFILE_SUB = "Ranks, badges and past seasons";
export const PERSON_ADD = "Add friend";
export const PERSON_ADD_SUB = "Send a friend request";
export const PERSON_MORE = "More: remove, block or report";
export const PERSON_MORE_TITLE = "More";
export const PERSON_REMOVE = "Remove friend";
export const PERSON_BLOCK = "Block";
export const PERSON_UNBLOCK = "Unblock";
export const PERSON_REPORT = "Report name";
export const PERSON_REPORTED = "Thanks. We will take a look.";
export const PERSON_REPORT_TITLE = "Report this name";
/** The reasons the server takes for a name report (league_core REPORT_REASONS), in plain words. */
export const PERSON_REPORT_REASONS: { key: string; label: string }[] = [
  { key: "offensive", label: "Offensive" },
  { key: "harassment", label: "Harassment" },
  { key: "hate", label: "Hateful" },
  { key: "sexual", label: "Sexual" },
  { key: "impersonation", label: "Pretending to be someone" },
  { key: "spam", label: "Spam" },
  { key: "other", label: "Something else" },
];
export const PERSON_REMOVE_PROMPT = "Remove this friend?";
export const PERSON_BLOCK_PROMPT = "Block this person? They are removed from your friends and cannot find you.";
export const PERSON_INVITE_TITLE = "Invite to a league";
export const PERSON_INVITED = "Invited";
export const PERSON_LOAD_ERROR = "We could not load this person.";
export const PERSON_NO_LEAGUES = "You have no league open to invite them to.";
export const PERSON_LEAGUES_ERROR = "We could not load your leagues.";

const RELATION: Record<PersonState, string> = {
  friends: "Friends",
  requested: "Request sent",
  requested_you: "Asked to be your friend",
  blocked: "Blocked",
  none: "Played with you",
  you: "You",
};

/** "Friends, Gold I": the relation, then the public rank when there is one. */
export function personRelationLine(card: Pick<PersonCardData, "state" | "rank">): string {
  return [RELATION[card.state], card.rank].filter(Boolean).join(", ");
}

export interface PersonFact {
  key: string;
  value: string;
  label: string;
}

/** Up to three facts, each only when the server sent it: leagues together, seasons played. (No head-to-head record: the server cannot compute one truthfully.) */
export function personFacts(card: Pick<PersonCardData, "facts">): PersonFact[] {
  const out: PersonFact[] = [];
  const together = whole(card.facts.leagues_together);
  if (together > 0) out.push({ key: "together", value: String(together), label: together === 1 ? "League together" : "Leagues together" });
  const seasons = whole(card.facts.seasons_played);
  if (seasons > 0) out.push({ key: "seasons", value: String(seasons), label: seasons === 1 ? "Season played" : "Seasons played" });
  return out.slice(0, 3);
}

export type PersonActionKey = "invite" | "trade" | "profile" | "add" | "accept";

export interface PersonAction {
  key: PersonActionKey;
  label: string;
  sub: string;
}

/**
 * The rows under the facts, in order. Invite and Offer a trade are for friends; Offer a trade needs a friends league you both are in that is
 * running; See profile only when a public profile exists; Add friend when you are not friends (and nobody blocked anybody). A blocked person
 * and yourself get none: Unblock lives in More.
 */
export function personActions(card: PersonCardData): PersonAction[] {
  if (card.state === "you" || card.state === "blocked") return [];
  const out: PersonAction[] = [];
  if (card.state === "friends") out.push({ key: "invite", label: PERSON_INVITE, sub: PERSON_INVITE_SUB });
  if (card.state === "friends" && card.trade_leagues.length > 0) {
    out.push({ key: "trade", label: PERSON_OFFER_TRADE, sub: card.trade_leagues.length === 1 ? `In ${card.trade_leagues[0]!.name}` : "Pick a league" });
  }
  if (card.public_id) out.push({ key: "profile", label: PERSON_PROFILE, sub: PERSON_PROFILE_SUB });
  if (card.state === "none") out.push({ key: "add", label: PERSON_ADD, sub: PERSON_ADD_SUB });
  if (card.state === "requested_you") out.push({ key: "accept", label: "Accept request", sub: "Become friends" });
  return out;
}

/** The "More" actions: remove (friends only), block or unblock, report the name. Never for yourself. */
export function personMoreKeys(card: Pick<PersonCardData, "state">): ("remove" | "block" | "unblock" | "report")[] {
  if (card.state === "you") return [];
  const out: ("remove" | "block" | "unblock" | "report")[] = [];
  if (card.state === "friends") out.push("remove");
  out.push(card.state === "blocked" ? "unblock" : "block");
  out.push("report");
  return out;
}

/** `GET /friends/blocks`: the people you blocked. `name` is a username where they have one. */
export interface BlockedRow {
  id: number;
  name: string;
  at: string;
  crest_seed?: string;
}

export type BlocksResponse = { ok: boolean; reason: string; message?: string; blocks?: BlockedRow[] };

/** Where a person's public profile is (the same page the chat's profile action opens). */
export function personProfilePath(publicId: string): string {
  return `/sim-leagues/profile/${encodeURIComponent(publicId)}`;
}

/** Where a trade offer is made in a friends league. */
export function personTradePath(leagueId: string): string {
  return `/sim-leagues/${encodeURIComponent(leagueId)}/trades`;
}
