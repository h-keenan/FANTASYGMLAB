// Twin file: web-next/src/lib/simDaily.ts and mobile/src/lib/simDaily.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The Daily Season: the response types of /v1/sim/daily, /daily/start and /daily/leaderboard, and the words and view helpers the card on
// the Fantasy Sim start page, the finished result and the daily leaderboard use. Pure, no React. Backend: modules/sim/daily_play.py,
// daily_core.py, daily_api.py. A person is shown by username only ("Player" without one), never by a team name or an email.
import { isLeaguesOff, localDayTimeText, ordinal, parseWhen, recordText, type LeagueEnvelope } from "./simLeagues.ts";
import { simErrorText } from "./simErrorText.ts";
import type { RankInfo } from "./simLeagueRanks.ts";
import { usernameLabel } from "./simUsername.ts";

// ----------------------------------------------------------------------------------------------------------- types

export type DailyStatus = "not_started" | "starting" | "playing" | "finished" | "abandoned";
export type DailyWhich = "today" | "yesterday";

export interface DailyDay {
  day_key: string;
  opens_at: string;
  next_opens_at: string;
  counts_until: string;
}

export interface DailyMode {
  key: "takeover" | "rescue" | "draft" | string;
  label: string;
  blurb: string;
}

/** Draft day: your seat in the draft (1 = first pick), the number of teams and the number of rounds. */
export interface DailySeat {
  pick: number;
  teams: number;
  rounds: number;
}

export interface DailyTheme {
  title: string;
  description: string;
  tier: string;
  /** A Draft day carries `seat` instead of `strength`: nobody is handed a team, so there is no strength to show. */
  seat?: DailySeat;
  strength?: { rank: number; teams: number; points_per_week: number; league_average: number; points_vs_average: number };
}

/** The finished season. `points_change`, `rank_before` and `rank_after` are null until the rank row is written. */
export interface DailyResult {
  finish: string;
  finish_label: string;
  wins: number;
  losses: number;
  ties: number;
  points: number;
  finished_at: string;
  points_change: number | null;
  rank_before: RankInfo | null;
  rank_after: RankInfo | null;
}

export interface DailyYou {
  status: DailyStatus;
  game_id: string | null;
  team_name: string | null;
  started_at?: string;
  result: DailyResult | null;
}

export interface DailyScoring {
  state: "not_started" | "open" | "ranked" | "unranked" | string;
  counts: boolean | null;
  reason: string;
  message: string;
  counts_hours: number;
  counts_until: string;
}

export interface DailyYesterday {
  day: DailyDay;
  you: DailyYou;
  scoring: DailyScoring;
}

export interface DailyToday {
  day: DailyDay;
  mode: DailyMode;
  theme: DailyTheme;
  you: DailyYou;
  scoring: DailyScoring;
  streak: { days: number; finished_today: boolean };
  yesterday: DailyYesterday | null;
  rules?: unknown;
  /** Start only: true when this call made the attempt, false when it was already there. */
  created?: boolean;
}

/** `GET /daily` and `POST /daily/start`: an envelope, plus the day's view when ok. */
export type DailyTodayResponse = LeagueEnvelope & Partial<DailyToday>;

export interface DailyBoardRow {
  place: number;
  /** The team name. Not shown: the board names people by username (`dailyRowName`). */
  name: string;
  finish: string;
  finish_label: string;
  wins: number;
  losses: number;
  ties: number;
  points: number;
  is_you: boolean;
  public_id: string | null;
  name_hidden: boolean;
  /** The person's username when USERNAMES_ENABLED and they have one; "Player" when it is hidden for you. */
  username?: string;
}

export interface DailyBoardResponse extends LeagueEnvelope {
  day?: DailyDay;
  which?: DailyWhich;
  closes_at?: string;
  note?: string;
  scoring?: DailyScoring | null;
  /** The reasons a team name can be reported for (the same list as in a league). */
  report_reasons?: string[];
  rows?: DailyBoardRow[];
  page?: number;
  pages?: number;
  page_size?: number;
  total?: number;
  top?: number;
  you?: DailyBoardRow | null;
}

// -------------------------------------------------------------------------------------------------------------- words

export const DAILY_TITLE = "Daily Season";
export const DAILY_LOAD_ERROR = "Could not load the Daily Season. Try again.";
export const DAILY_START_ERROR = "Could not start the season. Try again.";
export const DAILY_PLAY = "Play today's season";
export const DAILY_CONTINUE = "Continue";
export const DAILY_BOARD_BUTTON = "See the leaderboard";
export const DAILY_FINISH_YESTERDAY = "Finish yesterday's season";
export const DAILY_NEW_DAY = "A new day started. Here is today's season.";
export const DAILY_FREE_LINE = "Free. One try a day. The same ready-made team for everyone.";
export const DAILY_START_TITLE = "Today's season";
export const DAILY_START_NOTE = "One try. Finish within 48 hours of the day's start to be ranked.";
export const DAILY_START_BUTTON = "Start the season";
export const DAILY_PLAY_DRAFT = "Start today's draft";
export const DAILY_START_TITLE_DRAFT = "Today's draft";
export const DAILY_FREE_LINE_DRAFT = "Free. One try a day. The same pool and the same seat for everyone.";
export const DAILY_START_NOTE_DRAFT = "One try. Picks cannot be undone, and you can leave and come back. Finish the season within 48 hours of the day's start to be ranked.";
export const DAILY_START_BUTTON_DRAFT = "Start the draft";
export const DAILY_NO_USERNAME = "Player";
export const DAILY_PICK_USERNAME = "Pick a username";
export const DAILY_PICK_USERNAME_NOTE = "Other people see you as Player until you pick one.";
export const DAILY_REPORT_OPEN = "Report a username";
export const DAILY_REPORT_PICK = "Which username is a problem?";
export const DAILY_RANK_PENDING_TITLE = "Your rank change is being worked out";
export const DAILY_RANK_PENDING_NOTE = "It shows here as soon as it is ready. Check back in a moment.";
export const DAILY_RANK_MOVED_TITLE = "What moved your rank";
export const DAILY_RESULT_TITLE = "Your Daily Season";
export const DAILY_ABANDONED_TITLE = "Today's try is used";
export const DAILY_ABANDONED_NOTE = "That game was deleted before it finished. A new season opens tomorrow.";
export const DAILY_BOARD_TITLE = "Daily leaderboard";
export const DAILY_BOARDS: { key: DailyWhich; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
];
export const DAILY_BOARD_EMPTY = { title: "No finished seasons yet", subtitle: "The board fills in as people finish. Yours can be first." };
export const DAILY_BOARD_LOAD_ERROR = "Could not load the leaderboard. Try again.";
export const DAILY_BOARD_MORE_ERROR = "Could not load more. Try again.";
export const DAILY_BOARD_PAGE_SIZE = 25;
export const DAILY_BOARD_PEOPLE_ONLY = "People only. Bots never appear here.";
export const DAILY_NOT_OPEN = { title: "The Daily Season is not open yet", subtitle: "Check back soon." };

const REASONS: Record<string, string> = {
  sim_busy: "Busy right now. Try again.",
  sim_storage_unavailable: "The Daily Season is not available yet.",
  not_reportable: "That username can not be reported.",
};

/** The plain message for an answer that was not ok. */
export function dailyReasonMessage(reason: string | undefined, message?: string): string {
  const known = reason ? REASONS[reason] : undefined;
  if (known) return known;
  return message && !/^Request failed/.test(message) ? message : DAILY_LOAD_ERROR;
}

// ------------------------------------------------------------------------------------------------------ the answer

/** The day's view when the answer has one, else null (a refusal or a missing part). */
export function asDaily(res: DailyTodayResponse | null | undefined): DailyToday | null {
  if (!res || !res.ok || !res.day || !res.mode || !res.theme || !res.you || !res.scoring || !res.streak) return null;
  return { day: res.day, mode: res.mode, theme: res.theme, you: res.you, scoring: res.scoring, streak: res.streak, yesterday: res.yesterday ?? null, rules: res.rules, created: res.created };
}

/** True when the day on screen is over: the next day has opened, so a start now would start a different season. */
export function dayRolledOver(day: Pick<DailyDay, "next_opens_at"> | null | undefined, nowMs: number): boolean {
  const next = parseWhen(day?.next_opens_at);
  return next !== null && nowMs >= next;
}

/** True when a start answer is for another day than the card showed: re-read and show the new day instead of acting on the old one. */
export function sameDay(a: Pick<DailyDay, "day_key"> | null | undefined, b: Pick<DailyDay, "day_key"> | null | undefined): boolean {
  return !!a && !!b && a.day_key === b.day_key;
}

/** When to read the day again: the moment the next day opens (the shared refresh rule adds its small delay). */
export function dailyDueAt(d: Pick<DailyTodayResponse, "day"> | null | undefined): string | null {
  return d?.day?.next_opens_at ?? null;
}

// --------------------------------------------------------------------------------------------------------- the card

export type DailyCardKind = "start" | "continue" | "finished" | "used";

/** Which card to draw: not started, in play, done, or the try is used (a deleted game). */
export function dailyCardKind(you: Pick<DailyYou, "status">): DailyCardKind {
  if (you.status === "finished") return "finished";
  if (you.status === "playing" || you.status === "starting") return "continue";
  if (you.status === "abandoned") return "used";
  return "start";
}

/** True on a Draft day: the try starts with a draft, from the same pool, seat and AI GMs for everyone. */
export function isDraftDay(mode: Pick<DailyMode, "key"> | null | undefined): boolean {
  return mode?.key === "draft";
}

/** "You pick 5th of 12". Empty when the day has no seat. */
export function draftSeatText(seat: DailySeat | null | undefined): string {
  return seat ? `You pick ${ordinal(seat.pick)} of ${seat.teams}` : "";
}

/** The Draft day preview line under the sentence: the seat and the number of rounds ("You pick 5th of 12 · 14 rounds"). */
export function draftPreviewLine(theme: Pick<DailyTheme, "seat">): string {
  const seat = theme.seat;
  return seat ? `${draftSeatText(seat)} · ${seat.rounds} rounds` : "";
}

/** The words of the start sheet for the day's mode. */
export function dailyStartWords(mode: Pick<DailyMode, "key"> | null | undefined): { title: string; free: string; note: string; button: string } {
  return isDraftDay(mode)
    ? { title: DAILY_START_TITLE_DRAFT, free: DAILY_FREE_LINE_DRAFT, note: DAILY_START_NOTE_DRAFT, button: DAILY_START_BUTTON_DRAFT }
    : { title: DAILY_START_TITLE, free: DAILY_FREE_LINE, note: DAILY_START_NOTE, button: DAILY_START_BUTTON };
}

/** The one main button's words. Null when there is nothing to press (a used try). */
export function dailyMainLabel(kind: DailyCardKind, mode?: Pick<DailyMode, "key"> | null): string | null {
  if (kind === "start") return isDraftDay(mode) ? DAILY_PLAY_DRAFT : DAILY_PLAY;
  if (kind === "continue") return DAILY_CONTINUE;
  if (kind === "finished") return DAILY_BOARD_BUTTON;
  return null;
}

/** "3 day streak", "1 day streak". Empty below one day: a streak is shown only when there is one. */
export function streakText(days: number | null | undefined): string {
  const n = Math.floor(days ?? 0);
  return n >= 1 ? `${n} day streak` : "";
}

/** "47h 12m left to be ranked" while the window is open, else empty. Read from `counts_until`, never from a message. */
export function timeLeftText(countsUntil: string | null | undefined, nowMs: number): string {
  const at = parseWhen(countsUntil);
  if (at === null || at <= nowMs) return "";
  const left = Math.floor((at - nowMs) / 60_000);
  if (left < 1) return "Under a minute left to be ranked";
  const h = Math.floor(left / 60);
  const m = left % 60;
  return `${h > 0 ? `${h}h ` : ""}${m}m left to be ranked`;
}

/** The time line on a card: only while the season is open (not started or in play) and the window has not closed. */
export function cardTimeLeft(today: Pick<DailyToday, "you" | "scoring">, nowMs: number): string {
  const kind = dailyCardKind(today.you);
  if (kind === "finished" || kind === "used") return "";
  return timeLeftText(today.scoring.counts_until, nowMs);
}

/** Yesterday's season while it is still unfinished and can still count. Null otherwise. */
export function yesterdayOpen(today: Pick<DailyToday, "yesterday">, nowMs: number): { gameId: string; left: string } | null {
  const y = today.yesterday;
  if (!y || !y.you.game_id) return null;
  if (y.you.status !== "playing" && y.you.status !== "starting") return null;
  const left = timeLeftText(y.scoring.counts_until, nowMs);
  return left ? { gameId: y.you.game_id, left } : null;
}

// ------------------------------------------------------------------------------------------------ the finished result

export type DailyResultState = "none" | "pending" | "unranked" | "ready";

/**
 * What the finished result can show. `ready` once the rank row is written; `pending` while a ranked season waits for it (re-read on
 * return); `unranked` for a late finish, which is never written and says why.
 */
export function dailyResultState(you: Pick<DailyYou, "result">, scoring: Pick<DailyScoring, "counts">): DailyResultState {
  const r = you.result;
  if (!r) return "none";
  if (scoring.counts === false) return "unranked";
  return r.points_change === null || r.points_change === undefined || !r.rank_before || !r.rank_after ? "pending" : "ready";
}

/** "11-3, Champion". */
export function dailyResultLine(r: Pick<DailyResult, "wins" | "losses" | "ties" | "finish_label">): string {
  return `${recordText(r)}, ${r.finish_label}`;
}

/** The rank before and after, only when both are there. */
export function dailyRankMove(r: Pick<DailyResult, "points_change" | "rank_before" | "rank_after">): { before: RankInfo; after: RankInfo; change: number } | null {
  if (r.points_change === null || r.points_change === undefined || !r.rank_before || !r.rank_after) return null;
  return { before: r.rank_before, after: r.rank_after, change: r.points_change };
}

/** Season points scored, one decimal ("1,284.5"). */
export function pointsScoredText(points: number): string {
  return points.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 1 });
}

// ------------------------------------------------------------------------------------------------------ the leaderboard

/** The next page to ask for, from what the last answer said. Null on the last page. */
export function nextDailyPage(res: Pick<DailyBoardResponse, "page" | "pages">): number | null {
  const page = res.page ?? 1;
  return page < (res.pages ?? 1) ? page + 1 : null;
}

/** Who a board row is: "@username", or "Player" for somebody without one or whose username is hidden for you. Never the team name. */
export function dailyRowName(r: Pick<DailyBoardRow, "username">): string {
  return usernameLabel(r.username) || DAILY_NO_USERNAME;
}

/** True when your own row is on the board without a username: offer to pick one. */
export function dailyNeedsUsername(res: Pick<DailyBoardResponse, "rows" | "you">): boolean {
  const mine = (res.rows ?? []).find((r) => r.is_you) ?? res.you;
  return !!mine && !mine.username;
}

const rowKey = (r: DailyBoardRow) => r.public_id ?? `place-${r.place}-${r.name}`;

/** Adds a page to what has loaded: a person already shown is not doubled when a page is asked for twice. */
export function mergeDailyRows(have: DailyBoardRow[], page: DailyBoardRow[]): DailyBoardRow[] {
  const seen = new Set(have.map(rowKey));
  return [...have, ...page.filter((r) => !seen.has(rowKey(r)))];
}

export { rowKey as dailyRowKey };

/** Your own row first when it is not in the rows on the first page. Null when it is already listed or the server sent none. */
export function pinnedDailyYou(firstPage: DailyBoardRow[], you: DailyBoardRow | null | undefined): DailyBoardRow | null {
  if (!you) return null;
  return firstPage.some((r) => r.is_you) ? null : you;
}

export function dailyRowSubtitle(r: Pick<DailyBoardRow, "is_you" | "finish_label" | "wins" | "losses" | "ties">): string {
  return `${r.is_you ? "You · " : ""}${r.finish_label} · ${recordText(r)}`;
}

export function dailyRowAria(r: DailyBoardRow): string {
  return `${r.place}. ${dailyRowName(r)}${r.is_you ? " (you)" : ""}, ${r.finish_label}, ${recordText(r)}, ${pointsScoredText(r.points)} points`;
}

export function dailyBoardIsEmpty(res: Pick<DailyBoardResponse, "rows" | "you">): boolean {
  return (res.rows ?? []).length === 0 && !res.you;
}

/** "Ranking closes Mon, Jan 4 at 8:00 PM EST." in the person's own zone, or "Ranking has closed." once it has. Empty without a time. */
export function boardClosesLine(closesAt: string | null | undefined, nowMs: number, locale?: string, timeZone?: string): string {
  const at = parseWhen(closesAt);
  if (at === null) return "";
  return at <= nowMs ? "Ranking has closed." : `Ranking closes ${localDayTimeText(closesAt, locale, timeZone)}.`;
}

// -------------------------------------------------------------------------------------------------------------- starting

/** What a tap on the main button does for each card: open the game, show what one try means first, finish setting the game up, or go to the board. */
export type DailyAction = "sheet" | "open" | "resume" | "board" | "none";

export function dailyAction(kind: DailyCardKind): DailyAction {
  if (kind === "start") return "sheet";
  if (kind === "continue") return "open";
  if (kind === "finished") return "board";
  return "none";
}

export type DailyStartOutcome =
  | { kind: "open"; gameId: string; today: DailyToday }
  /** The day moved on (or the answer was for another day): nothing was started for the old day; show the new view. */
  | { kind: "moved"; today: DailyToday | null }
  | { kind: "off" }
  | { kind: "error"; message: string };

/**
 * Start (or resume) today's season. Starting is safe to repeat: the server answers the same game for a double tap, a second device and a
 * retry. If the day on screen is already over, it reads the day again instead of starting, so a tap never starts the wrong day.
 */
export async function startDailySeason(deps: {
  shown: Pick<DailyDay, "day_key" | "next_opens_at">;
  /** Defaults to the clock; tests pass one. */
  nowMs?: number;
  start: () => Promise<DailyTodayResponse>;
  read: () => Promise<DailyTodayResponse>;
}): Promise<DailyStartOutcome> {
  try {
    if (dayRolledOver(deps.shown, deps.nowMs ?? Date.now())) return { kind: "moved", today: asDaily(await deps.read()) };
    const res = await deps.start();
    if (!res.ok) return { kind: "error", message: dailyReasonMessage(res.reason, res.message) };
    const today = asDaily(res);
    if (!today) return { kind: "error", message: DAILY_START_ERROR };
    if (!sameDay(deps.shown, today.day)) return { kind: "moved", today };
    return today.you.game_id ? { kind: "open", gameId: today.you.game_id, today } : { kind: "error", message: DAILY_START_ERROR };
  } catch (e) {
    return isLeaguesOff(e) ? { kind: "off" } : { kind: "error", message: simErrorText(e, DAILY_START_ERROR) };
  }
}

/** The season a game id belongs to: today's or yesterday's attempt. Null for any older game (the board is still one tap away). */
export function dailyEntryFor(today: DailyToday, gameId: string): { which: DailyWhich; day: DailyDay; you: DailyYou; scoring: DailyScoring } | null {
  if (today.you.game_id === gameId) return { which: "today", day: today.day, you: today.you, scoring: today.scoring };
  const y = today.yesterday;
  if (y && y.you.game_id === gameId) return { which: "yesterday", day: y.day, you: y.you, scoring: y.scoring };
  return null;
}

/** A username on the board somebody else may report: another person, with an id to name them by and a username that is not already hidden. */
export function canReportDailyRow(row: Pick<DailyBoardRow, "is_you" | "public_id" | "username">): boolean {
  return !row.is_you && !!row.public_id && dailyRowName(row) !== DAILY_NO_USERNAME;
}

export const DAILY_REPORT_ERROR = "Could not send the report. Try again.";
