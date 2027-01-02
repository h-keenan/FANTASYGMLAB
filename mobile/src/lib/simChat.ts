/**
 * League chat (Fantasy Sim, modules/sim/league_chat.py): everything that is not drawing. Merging and ordering messages, grouping runs by one
 * person, day separators in the viewer's own time, poll timing, the sending states, the texts, and which actions a message offers.
 *
 * Byte-identical lib twin of mobile/src/lib/simChat.ts (scripts/check_lib_twins.mjs). No React, no network, no clock of its own: callers pass
 * `now`. The text of a message is data on screen only; nothing here logs it, and no function here sends it anywhere.
 */

import type { IconName } from "./iconNames.ts";
import { createCommandIds, ordinal, recordText } from "./simLeagues.ts";

/** The one added field on the league answer: absent when the feature is off. */
export interface ChatAvailability {
  available: boolean;
}

export interface ChatFrom {
  team_id: string | null;
  team_name: string;
  /** Only when the server sends one (usernames). */
  username?: string | null;
  /** Only when the person has a public profile. */
  public_id?: string | null;
}

export interface ChatMessage {
  id: number;
  deleted: boolean;
  text?: string;
  at: string;
  you?: boolean;
  from?: ChatFrom;
}

export interface ChatEnvelope {
  ok?: boolean;
  reason?: string;
  message?: string;
}

export interface ChatTermsBlock {
  version: string;
  points: string[];
}

/** GET /leagues/{id}/chat. */
export interface ChatReadResponse extends ChatEnvelope {
  messages?: ChatMessage[];
  recent?: ChatMessage[];
  gone?: number[];
  unchanged?: boolean;
  unread?: number;
  unread_more?: boolean;
  has_more?: boolean;
  next_before?: number | null;
  latest?: number;
  can_send?: boolean;
  muted?: boolean;
  off?: boolean;
  max_chars?: number;
  /** Only for the commissioner, on a full read: the team ids they muted. Absent for everyone else (and from an older server). */
  muted_teams?: string[];
  /** What the screen's header needs (name, status, whether you are the commissioner), so it need not load the league page. Absent from an older server. */
  league?: ChatLeagueInfo;
  terms?: ChatTermsBlock;
}

export interface ChatLeagueInfo {
  name?: string;
  status?: string;
  commissioner?: boolean;
  /** Your own team in this league (its id is its fixed seat): the header crest is this team's, the same colour as on every other page. Absent from an older server. */
  team_id?: string;
  team_name?: string;
}

/** On success `message` is the stored message; on a refusal it is the plain sentence for the reason. */
export interface ChatSendResponse {
  ok?: boolean;
  reason?: string;
  message?: ChatMessage | string;
  duplicate?: boolean;
}

/** What the account's one age answer says (server: modules/sim/age_check.py). Absent on an older server: treated as "needed". */
export interface ChatAge {
  status: "needed" | "ok" | "under_13";
  min_age?: number;
  fields?: string[];
  message?: string;
}

export interface ChatTermsResponse extends ChatEnvelope {
  version?: string;
  points?: string[];
  age_min?: number;
  age?: ChatAge;
  accepted?: boolean;
  off?: boolean;
}

export interface ChatBlockRow {
  id: number;
  /** Their latest team name as a stranger reads it. */
  name: string;
  /** Only with usernames on and when they have one (hidden names read "Player"). */
  username?: string | null;
  at?: string;
}

export interface ChatBlocksResponse extends ChatEnvelope {
  blocks?: ChatBlockRow[];
}

export const CHAT_MAX_CHARS = 300;
export const CHAT_REPORT_REASONS = ["offensive", "sexual", "hate", "harassment", "threat", "spam", "other"] as const;
export type ChatReportReason = (typeof CHAT_REPORT_REASONS)[number];

/** The words for each report reason (the server sends the codes). */
export const CHAT_REPORT_LABELS: Record<string, string> = {
  offensive: "Offensive",
  sexual: "Sexual",
  hate: "Hate",
  harassment: "Harassment",
  threat: "Threat",
  spam: "Spam",
  other: "Something else",
};

// ------------------------------------------------------------------ texts

export const CHAT_TITLE = "League chat";
export const CHAT_ENTRY_EMPTY = "No messages yet. Say hi.";
export const CHAT_ENTRY_JOIN = "Chat with your league.";
export const CHAT_EMPTY = "No messages yet. Say hi.";
export const CHAT_LOAD_ERROR = "The chat didn't load. Try again.";
export const CHAT_PLACEHOLDER_FALLBACK = "Message your league";
export const CHAT_MESSAGE_LABEL = "Message";
export const CHAT_SEND = "Send";
export const CHAT_SENDING = "Sending";
export const CHAT_NOT_SENT = "Not sent";
export const CHAT_TRY_AGAIN = "Try again";
export const CHAT_REMOVE_UNSENT = "Remove";
export const CHAT_NEW_MESSAGES = "New messages";
export const CHAT_OLDER = "Load older messages";
export const CHAT_OLDER_LOADING = "Loading older messages";
export const CHAT_OLDER_FAILED = "Older messages didn't load. Try again.";
export const CHAT_POLL_FAILED = "Can't refresh right now. Showing what we have.";
export const CHAT_MUTED_NOTE = "You can't send messages here right now.";
export const CHAT_FINISHED_NOTE = "This league has finished. The chat stays open to read and write.";
export const CHAT_GONE_TITLE = "This chat is not open to you";
export const CHAT_GONE_NOTE = "You are not a manager in this league any more.";
export const CHAT_UNAVAILABLE_TITLE = "Chat is not open yet";
export const CHAT_UNAVAILABLE_NOTE = "League chat will show up here.";
export const CHAT_OFF_TITLE = "Chat is off";
export const CHAT_OFF_NOTE = "You turned chat off. Nothing is shown or sent.";
export const CHAT_TURN_ON = "Turn on";
export const CHAT_MENU_LABEL = "Chat menu";
export const CHAT_MENU_OFF_HERE = "Turn off chat in this league";
export const CHAT_MENU_OFF_ALL = "Turn off all chats";
export const CHAT_MENU_BLOCKED = "Blocked people";
export const CHAT_MENU_RULES = "Chat rules";
export const CHAT_MESSAGE_MENU = "Message options";
export const CHAT_ACTION_REPORT = "Report message";
export const CHAT_ACTION_DELETE = "Delete message";
export const CHAT_ACTION_PROFILE = "View profile";
export const CHAT_ACTION_MUTE = "Mute in chat";
export const CHAT_ACTION_UNMUTE = "Let them chat again";
export const CHAT_BLOCK_NOTE = "You won't see each other's messages in any league.";
export const CHAT_BLOCK_CONFIRM = "Block";
export const CHAT_BLOCK_KEEP = "Cancel";
export const CHAT_REPORT_TITLE = "Report message";
export const CHAT_REPORT_NOTE = "Why are you reporting it? The message leaves your chat right away.";
export const CHAT_REPORT_DONE = "Reported. The message is hidden for you.";
export const CHAT_BLOCK_DONE = "Blocked. Their messages are hidden.";
export const CHAT_DELETE_DONE = "Message deleted.";
export const CHAT_MUTE_DONE = "Muted in this league.";
export const CHAT_UNMUTE_DONE = "They can chat again.";
export const CHAT_BLOCKS_TITLE = "Blocked people";
export const CHAT_BLOCKS_EMPTY = "You have not blocked anyone.";
export const CHAT_BLOCKS_NOTE = "Blocked people can't see your messages and you can't see theirs, in any league.";
export const CHAT_UNBLOCK = "Unblock";
export const CHAT_UNBLOCK_DONE = "Unblocked.";
export const CHAT_RULES_TITLE = "Chat rules";
export const CHAT_TERMS_TITLE = "Before you chat";
export const CHAT_TERMS_CHANGED_TITLE = "The chat rules changed";
export const CHAT_TERMS_CHANGED_NOTE = "Please read them again.";
export const CHAT_AGREE = "Agree and chat";
/** What a terms submit answers with when the server says the account is under 13 (the sheet then shows its calm message and no inputs). */
export const UNDER_13_MARK = "under_13";
export const CHAT_UNDER_13_TITLE = "Chat is not open for this account";
export const CHAT_SAVE_AND_CHAT = "Save and chat";
export const CHAT_ACTION_FAILED = "That did not work. Try again.";
export const CHAT_OFFLINE_SEND = "Not sent. Check your connection and try again.";
export const CHAT_YOU = "You";
export const CHAT_LIVE_REGION = "New chat messages";

/** The reasons the server can give for a send, written as the server writes them (used when an answer carries a code and no sentence). */
export const CHAT_REASON_TEXT: Record<string, string> = {
  empty: "Write something first.",
  too_long: `A message can be at most ${CHAT_MAX_CHARS} characters.`,
  no_links: "Links can't be sent in chat.",
  no_contact: "Phone numbers, emails and other contact details can't be sent in chat.",
  swearing: "Keep it clean: swearing can't be sent.",
  not_allowed: "That message can't be sent.",
  under_13: "Thanks for telling us. Chat is not open for your account.",
  age_needed: "Tell us your birth month and year to go on.",
  muted: CHAT_MUTED_NOTE,
  slow_down: "Slow down a little.",
  too_many: "You have sent a lot of messages. Try again in a few minutes.",
  chat_off: "Chat is turned off for you.",
  chat_not_available: "Chat is not available here.",
  chat_unavailable: "Chat is not available yet.",
  league_not_found: "League not found.",
};

export function reasonText(res: { ok?: boolean; reason?: string; message?: unknown } | null | undefined, fallback: string = CHAT_ACTION_FAILED): string {
  if (!res) return fallback;
  if (typeof res.message === "string" && res.message) return res.message;
  return CHAT_REASON_TEXT[res.reason ?? ""] ?? fallback;
}

// ------------------------------------------------------------------ the league card

/** "99+" above 99; the server counts up to 99 and says `unread_more` past it. Null when there is nothing to show. */
export function unreadBadge(unread: number | null | undefined, more?: boolean): string | null {
  const n = Math.max(0, Math.floor(Number(unread) || 0));
  if (more || n > 99) return "99+";
  return n > 0 ? String(n) : null;
}

/** The newest message on one line: "Team name: text". The caller truncates with CSS. Null when there is none. */
export function previewLine(messages: readonly ChatMessage[] | null | undefined): string | null {
  const list = messages ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]!;
    if (m.deleted || !m.text) continue;
    const who = m.you ? CHAT_YOU : m.from?.team_name || "";
    return who ? `${who}: ${m.text}` : m.text;
  }
  return null;
}

/** What the league card says under its title. */
export function entryLine(read: ChatReadResponse | null | undefined): string {
  if (!read || !read.ok) return CHAT_ENTRY_JOIN;
  if (read.off) return CHAT_OFF_TITLE;
  return previewLine(read.messages) ?? CHAT_ENTRY_EMPTY;
}

export function entryBadgeLabel(badge: string | null): string {
  if (!badge) return "";
  return badge === "99+" ? "More than 99 unread messages" : `${badge} unread ${badge === "1" ? "message" : "messages"}`;
}

/** Terms are asked (not an error) when a read answers these. `age_needed` is the same step: the birth month and year are missing. */
export function needsTerms(reason: string | undefined | null): boolean {
  return reason === "terms_needed" || reason === "terms_changed" || reason === "age_needed";
}

/** Under 13 on the account: a calm page with the server's message, no box, no other date to try. */
export function isUnder13(res: { reason?: string } | null | undefined): boolean {
  return !!res && res.reason === "under_13";
}

/** The sheet asks for the month and year unless the server says the account already has its answer. */
export function ageAsked(age: ChatAge | null | undefined): boolean {
  return !age || age.status === "needed";
}

/** The feature is off for this league or not built yet: nothing is shown. */
export function chatAbsent(res: ChatEnvelope | null | undefined): boolean {
  return !!res && res.ok === false && (res.reason === "chat_not_available" || res.reason === "chat_unavailable");
}

export function chatGone(res: ChatEnvelope | null | undefined): boolean {
  return !!res && res.ok === false && res.reason === "league_not_found";
}

// ------------------------------------------------------------------ messages

export function byId(a: { id: number }, b: { id: number }): number {
  return a.id - b.id;
}

/** Merge answers into the messages on screen: by id (a repeat replaces), oldest first, never a deleted one, and none of `gone`. */
export function mergeMessages(
  current: readonly ChatMessage[],
  ...incoming: readonly (readonly ChatMessage[] | null | undefined)[]
): ChatMessage[] {
  const map = new Map<number, ChatMessage>();
  for (const m of current) map.set(m.id, m);
  for (const list of incoming) for (const m of list ?? []) if (m && !m.deleted) map.set(m.id, m);
  return Array.from(map.values()).sort(byId);
}

export function dropIds(messages: readonly ChatMessage[], ids: readonly number[] | null | undefined): ChatMessage[] {
  if (!ids || ids.length === 0) return messages.slice();
  const gone = new Set(ids);
  return messages.filter((m) => !gone.has(m.id));
}

/** Everything a person's block or report takes off the screen at once: every message of that team (not yours). */
export function dropTeam(messages: readonly ChatMessage[], teamId: string | null | undefined): ChatMessage[] {
  if (!teamId) return messages.slice();
  return messages.filter((m) => m.you || m.from?.team_id !== teamId);
}

export type ChatPendingState = "sending" | "failed";

/** A message on its way: shown at once, keeps its `command_id` through every retry. */
export interface ChatPending {
  key: string;
  command_id: string;
  text: string;
  at: string;
  state: ChatPendingState;
}

export interface ChatState {
  messages: ChatMessage[];
  pending: ChatPending[];
  hasMore: boolean;
  nextBefore: number | null;
  /** The newest id any READ has answered (a poll asks for what is after it). A sent message never moves it. */
  latest: number;
  canSend: boolean;
  muted: boolean;
  off: boolean;
  maxChars: number;
  /** The team ids the commissioner muted, or null while the server has not said (not the commissioner, or an older server). */
  mutedTeams: string[] | null;
  /** The league's name, status and whether you are its commissioner, as the first read said; null from an older server. */
  league: ChatLeagueInfo | null;
  unread: number;
  unreadMore: boolean;
  /** Polls in a row that brought nothing new. */
  quiet: number;
  /** Polls in a row that failed. */
  failures: number;
  /** Every poll that has answered or failed: the next poll is scheduled from each one, whatever it brought. */
  polls: number;
  loaded: boolean;
}

export function initialChat(): ChatState {
  return { messages: [], pending: [], hasMore: false, nextBefore: null, latest: 0, canSend: false, muted: false, off: false, maxChars: CHAT_MAX_CHARS, mutedTeams: null, league: null, unread: 0, unreadMore: false, quiet: 0, failures: 0, polls: 0, loaded: false };
}

export type ChatAction =
  | { type: "first"; res: ChatReadResponse }
  | { type: "older"; res: ChatReadResponse }
  | { type: "poll"; res: ChatReadResponse }
  | { type: "pollFailed" }
  | { type: "addPending"; pending: ChatPending }
  | { type: "pendingState"; key: string; state: ChatPendingState }
  | { type: "removePending"; key: string }
  | { type: "sent"; key: string; message: ChatMessage }
  | { type: "removeId"; id: number }
  | { type: "removeTeam"; teamId: string | null | undefined }
  | { type: "setOff"; off: boolean }
  | { type: "setMuted"; muted: boolean }
  /** The commissioner muted (or let chat again) one team: the menu follows at once. */
  | { type: "teamMuted"; teamId: string; muted: boolean };

function flags(state: ChatState, res: ChatReadResponse): Pick<ChatState, "canSend" | "muted" | "off" | "maxChars"> {
  return {
    canSend: res.can_send ?? state.canSend,
    muted: res.muted ?? state.muted,
    off: res.off ?? state.off,
    maxChars: typeof res.max_chars === "number" && res.max_chars > 0 ? res.max_chars : state.maxChars,
  };
}

/** The whole chat store as one pure step. Every answer is merged by id, `gone` always wins, and a repeat of a known id changes nothing else. */
export function chatReduce(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "first": {
      const r = action.res;
      const messages = dropIds(mergeMessages([], r.messages), r.gone);
      const latest = typeof r.latest === "number" ? r.latest : messages.reduce((n, m) => Math.max(n, m.id), 0);
      return { ...state, ...flags(state, r), messages, hasMore: !!r.has_more, nextBefore: r.next_before ?? null, latest, unread: r.unread ?? 0, unreadMore: !!r.unread_more, mutedTeams: Array.isArray(r.muted_teams) ? r.muted_teams.map(String) : null, league: r.league && typeof r.league === "object" ? r.league : null, quiet: 0, failures: 0, loaded: true };
    }
    case "older": {
      const r = action.res;
      const messages = dropIds(mergeMessages(state.messages, r.messages), r.gone);
      return { ...state, messages, hasMore: !!r.has_more, nextBefore: r.next_before ?? null };
    }
    case "poll": {
      const r = action.res;
      const before = state.messages;
      const merged = dropIds(mergeMessages(state.messages, r.messages, r.recent), r.gone);
      const known = new Set(before.map((m) => m.id));
      const arrived = merged.some((m) => !known.has(m.id));
      const removed = merged.length < before.length || before.some((m) => !merged.some((n) => n.id === m.id));
      const latest = typeof r.latest === "number" ? Math.max(state.latest, r.latest) : state.latest;
      const same = merged.length === before.length && merged.every((m, i) => m === before[i] || (m.id === before[i]!.id && m.text === before[i]!.text));
      return {
        ...state,
        ...flags(state, r),
        messages: same ? before : merged,
        latest,
        unread: typeof r.unread === "number" ? r.unread : state.unread,
        unreadMore: typeof r.unread_more === "boolean" ? r.unread_more : state.unreadMore,
        quiet: arrived || removed ? 0 : state.quiet + 1,
        failures: 0,
        polls: state.polls + 1,
      };
    }
    case "pollFailed":
      return { ...state, quiet: state.quiet + 1, failures: state.failures + 1, polls: state.polls + 1 };
    case "addPending":
      return { ...state, pending: [...state.pending, action.pending], quiet: 0 };
    case "pendingState":
      return { ...state, pending: state.pending.map((p) => (p.key === action.key ? { ...p, state: action.state } : p)) };
    case "removePending":
      return { ...state, pending: state.pending.filter((p) => p.key !== action.key) };
    case "sent":
      return { ...state, pending: state.pending.filter((p) => p.key !== action.key), messages: mergeMessages(state.messages, [action.message]), quiet: 0 };
    case "removeId":
      return { ...state, messages: dropIds(state.messages, [action.id]) };
    case "removeTeam":
      return { ...state, messages: dropTeam(state.messages, action.teamId) };
    case "setOff":
      return { ...state, off: action.off, messages: action.off ? [] : state.messages, pending: action.off ? [] : state.pending };
    case "setMuted":
      return { ...state, muted: action.muted, canSend: action.muted ? false : state.canSend };
    case "teamMuted": {
      const rest = (state.mutedTeams ?? []).filter((t) => t !== action.teamId);
      return { ...state, mutedTeams: action.muted ? [...rest, action.teamId] : rest };
    }
  }
}

// ------------------------------------------------------------------ time and grouping

const FIVE_MIN_MS = 5 * 60 * 1000;
export const GROUP_GAP_MS = FIVE_MIN_MS;
/** A quiet spell this long gets a time on the message before it. */
export const STAMP_GAP_MS = 3 * FIVE_MIN_MS;

function parse(at: string): number {
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : 0;
}

export interface TimeOpts {
  /** An IANA zone; the viewer's own when absent. */
  timeZone?: string;
  locale?: string;
}

function fmt(options: Intl.DateTimeFormatOptions, opts?: TimeOpts) {
  return new Intl.DateTimeFormat(opts?.locale ?? "en-US", { ...options, ...(opts?.timeZone ? { timeZone: opts.timeZone } : {}) });
}

/** A calendar day in the viewer's own time, as a sortable key. */
export function dayKey(at: string | number, opts?: TimeOpts): string {
  return fmt({ year: "numeric", month: "2-digit", day: "2-digit" }, { ...opts, locale: "en-CA" }).format(typeof at === "number" ? at : parse(at));
}

/** "Today", "Yesterday", the weekday inside the last week, else "Dec 28" (with the year when it is another year). */
export function dayLabel(at: string, nowMs: number, opts?: TimeOpts): string {
  const key = dayKey(at, opts);
  if (key === dayKey(nowMs, opts)) return "Today";
  if (key === dayKey(nowMs - 24 * 3600 * 1000, opts)) return "Yesterday";
  const t = parse(at);
  const days = Math.round((nowMs - t) / (24 * 3600 * 1000));
  if (days > 0 && days < 7) return fmt({ weekday: "long" }, opts).format(t);
  const sameYear = fmt({ year: "numeric" }, opts).format(t) === fmt({ year: "numeric" }, opts).format(nowMs);
  return fmt(sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" }, opts).format(t);
}

/** "5:02 PM". */
export function timeLabel(at: string, opts?: TimeOpts): string {
  return fmt({ hour: "numeric", minute: "2-digit" }, opts).format(parse(at));
}

/** The one person a message comes from: the team (a team is one person in a friend league). Your own are always "you". */
export function authorKey(m: ChatMessage): string {
  return m.you ? "you" : `t:${m.from?.team_id ?? m.from?.team_name ?? ""}`;
}

export interface ChatRowDay {
  kind: "day";
  key: string;
  label: string;
}

export interface ChatRowMessage {
  kind: "message";
  key: string;
  message: ChatMessage;
  mine: boolean;
  /** The first of a run: its name (and crest) show once. */
  head: boolean;
  /** The last of a run: the crest sits beside it. */
  tail: boolean;
  /** Its time shows: the newest message, and any message followed by a long quiet spell or another day. */
  stamp: boolean;
  time: string;
}

export interface ChatRowPending {
  kind: "pending";
  key: string;
  pending: ChatPending;
}

export type ChatRow = ChatRowDay | ChatRowMessage | ChatRowPending;

/** Day separators and runs: messages by one person less than five minutes apart (and on one day) share one name. */
export function chatRows(messages: readonly ChatMessage[], pending: readonly ChatPending[], nowMs: number, opts?: TimeOpts): ChatRow[] {
  const rows: ChatRow[] = [];
  let lastDay = "";
  let prev: ChatMessage | null = null;
  const entries = messages.filter((m) => !m.deleted);
  entries.forEach((m, i) => {
    const key = dayKey(m.at, opts);
    const newDay = key !== lastDay;
    if (newDay) {
      rows.push({ kind: "day", key: `d:${key}`, label: dayLabel(m.at, nowMs, opts) });
      lastDay = key;
    }
    const sameRun = !newDay && prev !== null && authorKey(prev) === authorKey(m) && parse(m.at) - parse(prev.at) < GROUP_GAP_MS && parse(m.at) >= parse(prev.at);
    const next = entries[i + 1];
    const nextRun = next !== undefined && dayKey(next.at, opts) === key && authorKey(next) === authorKey(m) && parse(next.at) - parse(m.at) < GROUP_GAP_MS && parse(next.at) >= parse(m.at);
    rows.push({ kind: "message", key: `m:${m.id}`, message: m, mine: !!m.you, head: !sameRun, tail: !nextRun, stamp: next === undefined || dayKey(next.at, opts) !== key || parse(next.at) - parse(m.at) >= STAMP_GAP_MS, time: timeLabel(m.at, opts) });
    prev = m;
  });
  pending.forEach((p) => {
    const key = dayKey(p.at, opts);
    if (key !== lastDay) {
      rows.push({ kind: "day", key: `d:${key}`, label: dayLabel(p.at, nowMs, opts) });
      lastDay = key;
    }
    rows.push({ kind: "pending", key: `p:${p.key}`, pending: p });
  });
  return rows;
}

// ------------------------------------------------------------------ polling

export const POLL_FAST_MS = 5000;
export const POLL_SLOW_MS = 15000;
export const POLL_SLOWEST_MS = 30000;
/** Quiet polls before it slows to 15 seconds, and before it slows to 30. */
export const POLL_SLOW_AFTER = 6;
export const POLL_SLOWEST_AFTER = 12;
export const POLL_FAILURES_NOTICE = 3;

/** About every 5 seconds; 15 after a minute of nothing, 30 after three. Anything new (or a message you send) starts the 5 again. */
export function pollDelay(quiet: number): number {
  if (quiet >= POLL_SLOWEST_AFTER) return POLL_SLOWEST_MS;
  if (quiet >= POLL_SLOW_AFTER) return POLL_SLOW_MS;
  return POLL_FAST_MS;
}

/** Only a page you can see and that has focus is read again. */
export function shouldPoll(visible: boolean, focused: boolean, off: boolean = false): boolean {
  return visible && focused && !off;
}

/** The quiet line under the header after a few polls failed in a row. */
export function pollNotice(failures: number): string | null {
  return failures >= POLL_FAILURES_NOTICE ? CHAT_POLL_FAILED : null;
}

/** Newly arrived messages that are not yours, for the "New messages" button. */
export function arrivedFromOthers(before: readonly ChatMessage[], after: readonly ChatMessage[]): ChatMessage[] {
  const known = new Set(before.map((m) => m.id));
  return after.filter((m) => !known.has(m.id) && !m.you && !m.deleted);
}

/** One polite sentence for a screen reader, said once per batch of arrivals (an empty poll says nothing). */
export function announceText(arrived: readonly ChatMessage[]): string {
  if (arrived.length === 0) return "";
  if (arrived.length === 1) {
    const m = arrived[0]!;
    return `New message from ${m.from?.team_name || "your league"}: ${m.text ?? ""}`;
  }
  return `${arrived.length} new messages`;
}

// ------------------------------------------------------------------ reading position

/** What to tell the server was read: the highest message id really on screen that is past the read point. Null when nothing moved. */
export function readPoint(visibleIds: readonly number[], lastRead: number): number | null {
  let top = 0;
  for (const id of visibleIds) if (id > top) top = id;
  return top > lastRead ? top : null;
}

// ------------------------------------------------------------------ sending

/** The character count shows only near the limit: "272 / 300", or how far over. */
export function countText(length: number, max: number = CHAT_MAX_CHARS): string | null {
  const from = Math.max(0, max - 60);
  if (length < from) return null;
  return `${length} / ${max}`;
}

export function overLimit(length: number, max: number = CHAT_MAX_CHARS): boolean {
  return length > max;
}

/** Whether the box has something to send. */
export function canSendText(text: string, max: number = CHAT_MAX_CHARS): boolean {
  const t = text.trim();
  return t.length > 0 && text.length <= max;
}

/** Return sends on a computer; Shift+Return is a new line (the server turns it into a space); never while an input method is composing. */
export function sendsOnKey(e: { key: string; shiftKey?: boolean; isComposing?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }): boolean {
  return e.key === "Enter" && !e.shiftKey && !e.isComposing && !e.altKey;
}

export type SendOutcome =
  | { kind: "sent"; message: ChatMessage; duplicate: boolean }
  /** The text goes back into the box with this reason under it. */
  | { kind: "refused"; reason: string; calm: boolean; code: string }
  /** The terms (or a changed version) have to be agreed first. */
  | { kind: "terms"; reason: string }
  /** The chat is off or the league is gone: nothing can be sent. */
  | { kind: "closed"; reason: string; code: string }
  /** The username step was closed without a name: nothing was sent, and the text goes back into the box. */
  | { kind: "declined"; reason: string };

/** The reasons that are about pace, not about the text: said calmly. */
export function isRateReason(code: string | undefined | null): boolean {
  return code === "slow_down" || code === "too_many";
}

export function sendOutcome(res: ChatSendResponse): SendOutcome {
  if (res.ok && res.message && typeof res.message === "object") return { kind: "sent", message: res.message, duplicate: !!res.duplicate };
  const code = res.reason ?? "";
  if (needsTerms(code)) return { kind: "terms", reason: reasonText(res) };
  if (code === "under_13" || code === "chat_off" || code === "league_not_found" || code === "chat_not_available" || code === "chat_unavailable") return { kind: "closed", reason: reasonText(res), code };
  return { kind: "refused", reason: reasonText(res), calm: isRateReason(code), code };
}

/** One pending message for a text: the same `command_id` for every retry of it. */
export function newPending(text: string, commandId: string, nowIso: string, key: string = commandId): ChatPending {
  return { key, command_id: commandId, text, at: nowIso, state: "sending" };
}

// ------------------------------------------------------------------ the message menu

export type ChatActionKey = "report" | "block" | "profile" | "delete" | "mute" | "unmute";

export interface ChatMenuContext {
  commissioner: boolean;
  /** Teams this session knows are muted (the server does not list them). */
  muted?: ReadonlySet<string>;
  /** True when the server told us which teams are muted (then the menu shows exactly one of Mute and Let them chat again). */
  mutedKnown?: boolean;
}

/**
 * The actions of one message. Yours: Delete. Someone else's: Report, Block, View profile (only with a public id), and for the commissioner
 * Delete message and Mute (or Let them chat again; when it is not known whether they are muted, both).
 */
export function messageActions(m: ChatMessage, ctx: ChatMenuContext): ChatActionKey[] {
  if (m.deleted) return [];
  if (m.you) return ["delete"];
  const out: ChatActionKey[] = ["report", "block"];
  if (m.from?.public_id) out.push("profile");
  if (ctx.commissioner) {
    out.push("delete");
    const team = m.from?.team_id ?? "";
    if (team) {
      const isMuted = ctx.muted?.has(team);
      if (isMuted) out.push("unmute");
      else if (ctx.mutedKnown) out.push("mute");
      else out.push("mute", "unmute");
    }
  }
  return out;
}

/** What a tap on a person's name or crest offers: their profile first (when they have one), then mute (commissioner) and block. */
export function personActions(m: ChatMessage, ctx: ChatMenuContext): ChatActionKey[] {
  const all = messageActions(m, ctx);
  return (["profile", "mute", "unmute", "block"] as const).filter((k) => all.includes(k));
}

/** The person's place in this league, "2nd place, 3-1"; empty when the table does not list them yet. */
export function personPlace(m: ChatMessage, standings: readonly { team_id: string; rank: number; wins: number; losses: number; ties: number }[] | null | undefined): string {
  const row = standings?.find((r) => r.team_id === m.from?.team_id);
  if (!row) return "";
  return row.wins + row.losses + row.ties === 0 ? "No games played yet" : `${ordinal(row.rank)} place, ${recordText(row)}`;
}

export function actionLabel(key: ChatActionKey, m?: ChatMessage): string {
  switch (key) {
    case "report":
      return CHAT_ACTION_REPORT;
    case "block":
      return m?.from?.username ? `Block @${m.from.username}` : "Block";
    case "profile":
      return CHAT_ACTION_PROFILE;
    case "delete":
      return CHAT_ACTION_DELETE;
    case "mute":
      return CHAT_ACTION_MUTE;
    case "unmute":
      return CHAT_ACTION_UNMUTE;
  }
}

/** Only delete and block are destructive (red); everything else is calm. */
export function actionDestructive(key: ChatActionKey): boolean {
  return key === "delete" || key === "block";
}

/** The glyph of each message action in the menu (shared icon set). */
export function actionIcon(key: ChatActionKey): IconName {
  switch (key) {
    case "report":
      return "info";
    case "block":
    case "delete":
      return "close";
    case "profile":
      return "people";
    case "mute":
    case "unmute":
      return "bell";
  }
}

export function profilePath(m: ChatMessage): string | null {
  const id = m.from?.public_id;
  return id ? `/sim-leagues/profile/${encodeURIComponent(id)}` : null;
}

/** One row of the blocked list: the team name and, when there is one, `@username`. */
export function blockedLine(row: ChatBlockRow): { name: string; handle: string | null } {
  return { name: row.name, handle: row.username ? `@${row.username}` : null };
}

export function authorLine(m: ChatMessage): { name: string; handle: string | null; team_id: string | null } {
  const name = m.you ? CHAT_YOU : m.from?.team_name || "";
  const user = m.from?.username ? String(m.from.username).replace(/^@+/, "") : "";
  return { name, handle: user ? `@${user}` : null, team_id: m.from?.team_id ?? null };
}

/** Route of a chat page (web path; the app opens its own screen with the same id). */
export function chatPath(leagueId: string): string {
  return `/sim-leagues/${encodeURIComponent(leagueId)}/chat`;
}

/** The accessible name of a message bubble for a screen reader. */
export function messageLabel(m: ChatMessage, time: string): string {
  const who = m.you ? "You" : m.from?.team_name || "Someone";
  return `${who}, ${time}: ${m.text ?? ""}`;
}

export function placeholderFor(name: string | null | undefined): string {
  return name ? `Message ${name}` : CHAT_PLACEHOLDER_FALLBACK;
}

// ------------------------------------------------------------------ the controller

export type ChatPhase = "loading" | "ready" | "error" | "terms" | "absent" | "gone" | "under_13";
export type OlderState = "idle" | "loading" | "failed";

export interface ChatTermsInfo {
  version: string;
  points: string[];
  changed: boolean;
}

/** Everything a screen draws from one chat. */
export interface ChatSnapshot {
  chat: ChatState;
  phase: ChatPhase;
  error: string;
  terms: ChatTermsInfo | null;
  older: OlderState;
  /** The screen is in front (visible and focused): only then is anything read again. */
  active: boolean;
}

/** What the controller needs from the outside: the three calls, a timer, an id, and the one username gate. Nothing else. */
export interface ChatDeps {
  read: (q: { before?: number; since?: number; limit?: number }) => Promise<ChatReadResponse>;
  send: (text: string, commandId: string) => Promise<ChatSendResponse>;
  markRead: (upTo: number) => Promise<ChatEnvelope>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  nowIso: () => string;
  /** A rejected call that means the feature is switched off (a 404). */
  isOff: (error: unknown) => boolean;
  /** The words for a failed read; never includes message text. */
  errorText: (error: unknown, fallback: string) => string;
  newId?: () => string;
  /** THE username gate: resolves true when the person may go on. Absent: everybody passes. */
  usernameGate?: () => Promise<boolean>;
}

/**
 * The whole behaviour of one league chat, with no React and no network of its own: the first page, older pages, polling `since` (only while the
 * screen is in front, 5 then 15 then 30 seconds, never two reads at once, one read at once on return), sending with a stable `command_id`,
 * and marking read what was on screen. The web hook and the app hook only subscribe to it. Message text lives in the snapshot and nowhere else.
 */
export function createChatController(deps: ChatDeps) {
  let snap: ChatSnapshot = { chat: initialChat(), phase: "loading", error: "", terms: null, older: "idle", active: true };
  const listeners = new Set<() => void>();
  let timer: unknown = null;
  let ticket = 0;
  let reading = false;
  let lastRead = 0;
  let marking = false;
  let live = false;
  let seq = 0;
  const sending = new Set<string>();
  let gate = deps.usernameGate; // the screen hands over the latest one (setGate): a hook's function can change between renders
  const ids = createCommandIds(deps.newId);

  const set = (patch: Partial<ChatSnapshot>) => {
    snap = { ...snap, ...patch };
    listeners.forEach((l) => l());
  };
  const dispatch = (action: ChatAction) => set({ chat: chatReduce(snap.chat, action) });

  const clear = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };
  /** The next poll: about every 5 seconds, slower when nothing happens; none in the background. */
  const schedule = () => {
    clear();
    if (!live || snap.phase !== "ready" || !shouldPoll(snap.active, snap.active, snap.chat.off)) return;
    timer = deps.setTimer(() => {
      timer = null;
      void poll();
    }, pollDelay(snap.chat.quiet));
  };

  /** Where an answer sends the screen, or null when it is an ordinary answer. */
  const stopFor = (res: ChatReadResponse): Partial<ChatSnapshot> | null => {
    if (chatAbsent(res)) return { phase: "absent" };
    if (chatGone(res)) return { phase: "gone" };
    if (isUnder13(res)) return { phase: "under_13", error: reasonText(res) };
    if (needsTerms(res.reason)) return { phase: "terms", terms: { version: res.terms?.version ?? "", points: res.terms?.points ?? [], changed: res.reason === "terms_changed" } };
    return null;
  };

  async function first(): Promise<void> {
    const mine = ++ticket;
    reading = true;
    try {
      const res = await deps.read({});
      if (mine !== ticket) return;
      const stop = stopFor(res);
      if (stop) set(stop);
      else if (!res.ok) set({ phase: "error", error: reasonText(res, CHAT_LOAD_ERROR) });
      else {
        snap = { ...snap, chat: chatReduce({ ...initialChat(), pending: snap.chat.pending }, { type: "first", res }), phase: "ready", error: "", older: "idle" };
        lastRead = 0; // a reload keeps what is waiting to be sent ("Not sent" included): only the messages come again
        set({});
      }
    } catch (e) {
      if (mine !== ticket) return;
      if (deps.isOff(e)) set({ phase: "absent" });
      else set({ phase: "error", error: deps.errorText(e, CHAT_LOAD_ERROR) });
    } finally {
      if (mine === ticket) {
        reading = false;
        schedule();
      }
    }
  }

  async function poll(): Promise<void> {
    if (!live || reading || snap.phase !== "ready") return;
    const mine = ++ticket;
    reading = true;
    try {
      const res = await deps.read({ since: snap.chat.latest });
      if (mine !== ticket) return;
      const stop = stopFor(res);
      if (stop) set(stop);
      else if (!res.ok) dispatch({ type: "pollFailed" });
      else dispatch({ type: "poll", res });
    } catch (e) {
      if (mine !== ticket) return;
      if (deps.isOff(e)) set({ phase: "absent" });
      else dispatch({ type: "pollFailed" });
    } finally {
      if (mine === ticket) {
        reading = false;
        schedule();
      }
    }
  }

  async function loadOlder(): Promise<void> {
    const s = snap.chat;
    if (!live || !s.hasMore || s.nextBefore === null || reading || snap.phase !== "ready") return; // never two reads at once: the next scroll or tap asks again
    const mine = ++ticket;
    reading = true;
    set({ older: "loading" });
    try {
      const res = await deps.read({ before: s.nextBefore });
      if (mine !== ticket) return;
      if (!res.ok) set({ older: "failed" });
      else {
        dispatch({ type: "older", res });
        set({ older: "idle" });
      }
    } catch {
      if (mine === ticket) set({ older: "failed" });
    } finally {
      if (mine === ticket) {
        reading = false;
        schedule();
      }
    }
  }

  async function post(p: ChatPending): Promise<SendOutcome | null> {
    if (sending.has(p.key)) return null;
    sending.add(p.key);
    dispatch({ type: "pendingState", key: p.key, state: "sending" });
    try {
      const out = sendOutcome(await deps.send(p.text, p.command_id));
      ids.settle(p.key);
      if (out.kind === "sent") dispatch({ type: "sent", key: p.key, message: out.message });
      else dispatch({ type: "removePending", key: p.key });
      if (out.kind === "terms" || out.kind === "closed") void reload();
      return out;
    } catch (e) {
      if (deps.isOff(e)) {
        ids.settle(p.key);
        dispatch({ type: "removePending", key: p.key });
        set({ phase: "absent" });
        return null;
      }
      // A network failure: it stays with "Not sent", and Try again uses the same command_id, so it is stored once.
      dispatch({ type: "pendingState", key: p.key, state: "failed" });
      return { kind: "refused", reason: CHAT_OFFLINE_SEND, calm: true, code: "offline" };
    } finally {
      sending.delete(p.key);
      schedule();
    }
  }

  function reload(): Promise<void> {
    set({ phase: "loading" });
    return first();
  }

  return {
    getSnapshot: (): ChatSnapshot => snap,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Start reading (the first page). Safe to call again after `stop` (a screen that remounts). */
    start(): void {
      live = true;
      void reload();
    },
    /** Stop everything: no timer, and answers still on their way are ignored. */
    stop(): void {
      live = false;
      ticket += 1;
      reading = false;
      clear();
    },
    reload,
    poll,
    loadOlder,
    dispatch,
    /** The screen came to the front or went to the background. Coming back reads once at once. */
    setActive(active: boolean): void {
      if (active === snap.active) return;
      set({ active });
      if (active && live && snap.phase === "ready") void poll();
      else schedule();
    },
    /** Tell the server what was really on screen: the highest id in view past the read point. Only while the screen is in front. */
    markVisible(visibleIds: readonly number[]): void {
      if (!live || !snap.active || snap.phase !== "ready" || marking) return;
      const point = readPoint(visibleIds, lastRead);
      if (point === null) return;
      marking = true;
      deps
        .markRead(point)
        .then((res) => {
          if (res.ok) lastRead = Math.max(lastRead, point);
        })
        .catch(() => undefined)
        .finally(() => {
          marking = false;
        });
    },
    /** Show the message at once as sending, then send it. Resolves with how it went (null when ignored). */
    async send(text: string): Promise<SendOutcome | null> {
      const body = text.trim();
      if (!body) return null;
      if (gate && !(await gate())) return { kind: "declined", reason: "" }; // the ONE username gate call; the text is never dropped
      const key = `send:${++seq}`;
      const p = newPending(body, ids.idFor(key), deps.nowIso(), key);
      dispatch({ type: "addPending", pending: p });
      return post(p);
    },
    retry(key: string): Promise<SendOutcome | null> {
      const p = snap.chat.pending.find((x) => x.key === key);
      return p ? post(p) : Promise.resolve(null);
    },
    discard(key: string): void {
      ids.settle(key);
      dispatch({ type: "removePending", key });
    },
    /** A poll is due again now (after a send). */
    wake(): void {
      schedule();
    },
    /** The username step to run before a send (the screen's latest). */
    setGate(next: (() => Promise<boolean>) | undefined): void {
      gate = next;
    },
    setPhase(phase: ChatPhase): void {
      set({ phase });
    },
  };
}

export type ChatController = ReturnType<typeof createChatController>;
