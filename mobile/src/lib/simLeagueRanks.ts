// Twin file: web-next/src/lib/simLeagueRanks.ts and mobile/src/lib/simLeagueRanks.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Ranks for the ranked Fantasy Sim leagues: the response types of /v1/sim/leagues/rank, /leaderboard and /profile/{public_id}, the
// finished-league result, and the words and view helpers the rank pages use. Pure, no React. Backend: modules/sim/league_ranks.py and
// league_results.py. Only what the server sends is shown: there are no handles, usernames or emails anywhere in these answers.
import { localDayTimeText, parseWhen, recordText, signupClosed, twistOf, type LeagueEnvelope, type LeagueSummary, type LeagueTwist } from "./simLeagues.ts";
import { headedByUsername, usernameLabel } from "./simUsername.ts";

// ----------------------------------------------------------------------------------------------------------- types

export type RankMetal = "Bronze" | "Silver" | "Gold" | "Platinum" | "Diamond";
export type RankStep = "III" | "II" | "I";

export interface RankInfo {
  metal: RankMetal;
  step: RankStep;
  label: string;
  points: number;
  step_floor: number;
  step_ceiling: number | null;
  to_next: number | null;
  next_label: string | null;
  top_step: boolean;
}

export interface RankSeason {
  number: number;
  starts_on: string;
  ends_on: string;
  closed: boolean;
  leagues_in_season: number;
  leagues_counted: number;
}

export interface ResultGradeRow {
  key: string;
  label: string;
  letter: string | null;
  text: string;
}

export interface LeagueResultView {
  grade: { letter: string; rows: ResultGradeRow[] };
  points: { record: number; playoffs: number; draft: number; total: number; autopilot: boolean; reason: string };
  rank: { before: RankInfo; after: RankInfo; points_change: number; moved: "up" | "down" | "same" };
  finish: string;
  record: { wins: number; losses: number; ties: number };
}

/** What a finished ranked league carries as `result`: null (does not count), `{ready:false}` until written, else the full result. */
export type LeagueResult = ({ ready: true } & LeagueResultView) | { ready: false };

/** This rank season's rule change (null in a Classic season) and the next one's with the day its first league opens. */
export interface RankTwists {
  this: LeagueTwist | null;
  next: (LeagueTwist & { starts_on: string }) | null;
}

export interface MyRankResponse extends LeagueEnvelope {
  twists?: RankTwists | null;
  ladder?: { metal: RankMetal; step: RankStep; label: string; floor: number }[];
  season?: RankSeason | null;
  public_id?: string | null;
  has_rank?: boolean;
  rank?: RankInfo;
  points?: number;
  peak?: (RankInfo & { date: string }) | null;
  leagues_finished?: number;
  titles?: number;
  place?: { season: number | null; all_time: number | null };
  last_result?: LeagueResultView | null;
  daily_finished?: number;
  daily_titles?: number;
  last_daily?: { day_key: string; finish: string; points_change: number; rank: { before: RankInfo; after: RankInfo } } | null;
}

/** "This season: Superflex." The name only: the join card and the league page explain it. Empty in a Classic season (and when the server sends nothing). */
export function thisTwistLine(twists: RankTwists | null | undefined): string {
  const t = twistOf(twists?.this);
  return t ? `This season: ${t.name}.` : "";
}

/** "Next season: Short bench. Sign-up opens Sun, Jan 24 at 7:00 PM EST" (the opening moment in the reader's own zone). */
export function nextTwistLine(twists: RankTwists | null | undefined, locale?: string, timeZone?: string): string {
  const n = twists?.next;
  const t = twistOf(n);
  if (!n || !t) return "";
  const opens = parseWhen(`${n.starts_on}T00:00:00Z`) === null ? "" : localDayTimeText(`${n.starts_on}T00:00:00Z`, locale, timeZone);
  return `Next season: ${t.name}.${opens ? ` Sign-up opens ${opens}.` : ""}`;
}

export type BoardScope = "season" | "all_time";

export interface BoardEntry {
  place: number;
  public_id: string | null;
  team_name: string;
  name_hidden: boolean;
  rank: RankInfo;
  points: number;
  titles: number;
  is_you: boolean;
  /** The person's username when USERNAMES_ENABLED and they have one; "Player" when it is hidden for you. */
  username?: string;
  /** The card style this person wears (only while card styles are on). */
  card?: { id: string; name: string } | null;
}

export interface LeaderboardResponse extends LeagueEnvelope {
  scope?: BoardScope;
  season?: RankSeason | null;
  page?: number;
  page_size?: number;
  pages?: number;
  total?: number;
  ranked_people?: number;
  entries?: BoardEntry[];
  you?: BoardEntry | null;
}

export interface ProfileBadge {
  kind: "first_league" | "champion" | "best_draft" | "top_rank" | "season_end" | string;
  label: string;
  date: string;
  league: string;
  rank?: string;
  season?: number;
}

export interface PublicProfile {
  public_id: string;
  team_name: string;
  name_hidden: boolean;
  /** The person's username when USERNAMES_ENABLED and they have one; "Player" when it is hidden for you. */
  username?: string;
  is_you: boolean;
  member_since: string;
  leagues_finished: number;
  titles: number;
  /** Null (with `best_grade`) for a person who has only played Daily Seasons. */
  best_finish: { result: string; label: string } | null;
  best_grade: string | null;
  /** Daily Seasons played and won. Absent on an older server. */
  daily_finished?: number;
  daily_titles?: number;
  rank: RankInfo;
  peak_rank: RankInfo;
  badges: ProfileBadge[];
  report: { already_reported: boolean } | null;
  /** The card style this team wears (only while card styles are on; absent when the table is not set up). */
  card?: { id: string; name: string } | null;
}

export interface ProfileResponse extends LeagueEnvelope {
  profile?: PublicProfile;
}

// -------------------------------------------------------------------------------------------------------------- words

export const RANK_CARD_TITLE = "Your rank";
export const RANK_NONE_TITLE = "No rank yet";
export const RANK_NONE_NOTE = "Finish a ranked league to get one.";
export const RANK_LOAD_ERROR = "Could not load your rank. Try again.";
export const RANK_MOVED_TITLE = "What moved your rank";
export const RANK_AI_LINE = "An AI GM ran your team most nights, so no points were added. Losses still count.";
export const RESULT_PENDING_TITLE = "Your grade is being worked out";
export const RESULT_PENDING_NOTE = "It shows here as soon as it is ready. Check back in a moment.";
export const RESULT_LOAD_ERROR = "Could not check the next league. Try again.";
export const BOARD_TITLE = "Leaderboard";
export const BOARD_PEOPLE_ONLY = "People only. Bots never appear here.";
export const BOARD_EMPTY = { title: "No ranks yet", subtitle: "The board fills in when the first ranked league finishes." };
export const BOARD_LOAD_ERROR = "Could not load the leaderboard. Try again.";
export const BOARD_MORE_ERROR = "Could not load more. Try again.";
export const BOARD_SCOPES: { key: BoardScope; label: string }[] = [
  { key: "season", label: "This season" },
  { key: "all_time", label: "All time" },
];
export const BOARD_PAGE_SIZE = 25;
export const PROFILE_TITLE = "Profile";
export const PROFILE_LOAD_ERROR = "Could not load this profile. Try again.";
export const PROFILE_GONE = { title: "Team not found", subtitle: "That profile is not there." };
export const PROFILE_REPORT_OPEN = "Report this team name";
export const PROFILE_NONE_YET = "None yet";
export const PROFILE_REPORTED_NOTE = "You reported this name. You will not see it again.";
export const PROFILE_REPORT_ERROR = "Could not send the report. Try again.";
export const BADGE_PREVIEW = 4;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-11" or "2026-11-07" as "Nov 2026" (read from the text, never through a time zone). Empty when it is not a month. */
export function monthYear(stamp: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})/.exec(stamp ?? "");
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `${month} ${m[1]}` : "";
}

export function sinceText(stamp: string | null | undefined): string {
  const t = monthYear(stamp);
  return t ? `since ${t}` : "";
}

// ------------------------------------------------------------------------------------------------------------ shields

export const METAL_BASE: Record<RankMetal, string> = {
  Bronze: "#cd7f32",
  Silver: "#aeb8c4",
  Gold: "#f2b01e",
  Platinum: "#3fc1b5",
  Diamond: "#5b9cff",
};

/** Chevrons inside the shield: one for step III, two for II, three for I. Each is its y position in the 40 by 46 shield. */
export function stepChevrons(step: RankStep | string): number[] {
  return step === "I" ? [20, 27, 34] : step === "II" ? [23, 30] : [26];
}

/** The metal and step in a label like "Silver II" (a badge names its rank only by label). Null when it is not one. */
export function rankFromLabel(label: string | null | undefined): { metal: RankMetal; step: RankStep; label: string } | null {
  const m = /^(Bronze|Silver|Gold|Platinum|Diamond) (III|II|I)$/.exec(label ?? "");
  return m ? { metal: m[1] as RankMetal, step: m[2] as RankStep, label: m[0] } : null;
}

export function shieldLabel(rank: Pick<RankInfo, "label">): string {
  return `${rank.label} rank`;
}

function hexParts(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** A mix of two #rrggbb colours (t is how much of `b`), for platforms with no colour-mix. Always #rrggbb. */
export function mixHex(a: string, b: string, t: number): string {
  const pa = hexParts(a);
  const pb = hexParts(b);
  return "#" + pa.map((v, i) => Math.round(v + (pb[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

// ---------------------------------------------------------------------------------------------------- rank wording

/** How far through its step a rank is, 0 to 1 (the open-ended top step reads full). */
export function stepFraction(r: Pick<RankInfo, "points" | "step_floor" | "step_ceiling" | "top_step">): number {
  if (r.top_step || r.step_ceiling === null) return 1;
  const span = r.step_ceiling - r.step_floor;
  return span > 0 ? Math.min(1, Math.max(0, (r.points - r.step_floor) / span)) : 0;
}

/** "62 of 100 to Silver I", or the top step's own line. */
export function rankToNextLine(r: RankInfo): string {
  if (r.top_step || r.to_next === null || r.step_ceiling === null) return `${r.points} points. Top step.`;
  return `${r.points - r.step_floor} of ${r.step_ceiling - r.step_floor} to ${r.next_label}`;
}

/** "Silver II 38 to 62" inside one step, "Bronze I to Silver III" when the step changed. */
export function moveLine(rank: { before: RankInfo; after: RankInfo }): string {
  const { before, after } = rank;
  if (before.label === after.label) return `${after.label} ${before.points - before.step_floor} to ${after.points - after.step_floor}`;
  return `${before.label} to ${after.label}`;
}

export function signedPoints(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

/** The change chip: a gain is positive, anything else is neutral (a point loss is never red or amber). */
export function moveChip(change: number): { text: string; tone: "positive" | "neutral"; spoken: string } {
  if (change > 0) return { text: `+${change}`, tone: "positive", spoken: `Up ${change} points` };
  if (change < 0) return { text: `${change}`, tone: "neutral", spoken: `Down ${Math.abs(change)} points` };
  return { text: "0", tone: "neutral", spoken: "No change in points" };
}

export function placeLine(place: { season: number | null; all_time: number | null } | undefined, scope: "season" | "all_time" = "season"): string {
  const n = place?.[scope];
  return n ? `Place ${n}${scope === "season" ? " this season" : " all time"}` : "";
}

// ------------------------------------------------------------------------------------------------- the season result

export type ResultState = "none" | "pending" | "ready";

export function resultState(result: LeagueResult | null | undefined): ResultState {
  if (!result) return "none";
  return result.ready === true ? "ready" : "pending";
}

export function asReady(result: LeagueResult | null | undefined): ({ ready: true } & LeagueResultView) | null {
  return result && result.ready === true ? result : null;
}

export function finishWord(finish: string): string {
  if (finish === "champion") return "champion";
  if (finish === "runner_up") return "runner-up";
  if (finish === "semifinal") return "semifinalist";
  return String(finish).startsWith("lost_round") ? "made the playoffs" : "missed the playoffs";
}

/** "11-3, runner-up". */
export function resultSubtitle(r: Pick<LeagueResultView, "record" | "finish">): string {
  return `${recordText(r.record)}, ${finishWord(r.finish)}`;
}

/** The Record, Playoffs and Draft rows with the server's sentence. Trades has no letter and shows only when the server sent it. */
export function resultRows(grade: LeagueResultView["grade"]): ResultGradeRow[] {
  return (grade.rows ?? []).filter((r) => r.key !== "trades" || !!r.text);
}

export function pointParts(points: LeagueResultView["points"]): { key: string; label: string; text: string }[] {
  return [
    { key: "record", label: "Record", text: signedPoints(points.record) },
    { key: "playoffs", label: "Playoffs", text: signedPoints(points.playoffs) },
    { key: "draft", label: "Draft", text: signedPoints(points.draft) },
  ];
}

export type NextLeagueAction = { kind: "join"; id: string; name: string } | { kind: "date"; text: string };

const DAY_MS = 86_400_000;

/** The next Monday after today in the person's zone, "Mon, Jan 4". */
export function nextMondayText(nowMs: number, locale?: string, timeZone?: string): string {
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(new Date(nowMs));
  const index = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(weekday);
  const ahead = (8 - index) % 7 || 7;
  return new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone }).format(new Date(nowMs + ahead * DAY_MS));
}

/** The join button while sign-up is open, otherwise the date the next league starts or opens. */
export function nextLeagueAction(open: LeagueSummary[], nowMs: number, locale?: string, timeZone?: string): NextLeagueAction {
  const joinable = open.find((l) => l.status === "open" && !l.is_member && l.seats_open > 0 && !signupClosed(l, nowMs));
  if (joinable) return { kind: "join", id: joinable.id, name: joinable.name };
  const coming = open.find((l) => l.status === "open" && (parseWhen(l.starts_at) ?? 0) > nowMs);
  if (coming) return { kind: "date", text: `The next league starts ${localDayTimeText(coming.starts_at, locale, timeZone)}.` };
  return { kind: "date", text: `The next league opens for sign-up ${nextMondayText(nowMs, locale, timeZone)}.` };
}

// ------------------------------------------------------------------------------------------------------ the leaderboard

/** The next page to ask for, from what the last answer said. Null on the last page. */
export function nextBoardPage(res: Pick<LeaderboardResponse, "page" | "pages">): number | null {
  const page = res.page ?? 1;
  const pages = res.pages ?? 1;
  return page < pages ? page + 1 : null;
}

/** Adds a page to what has loaded: a person already shown is not doubled when a page is asked for twice. */
export function mergeBoard(have: BoardEntry[], page: BoardEntry[]): BoardEntry[] {
  const key = (e: BoardEntry) => e.public_id ?? `place-${e.place}`;
  const seen = new Set(have.map(key));
  return [...have, ...page.filter((e) => !seen.has(key(e)))];
}

/** The pinned own row: only when the server sent one and it is not already in the list. */
export function pinnedYou(entries: BoardEntry[], you: BoardEntry | null | undefined): BoardEntry | null {
  if (!you) return null;
  return entries.some((e) => e.is_you || (e.public_id !== null && e.public_id === you.public_id)) ? null : you;
}

export function entrySubtitle(e: Pick<BoardEntry, "is_you" | "rank">): string {
  return e.is_you ? "You" : e.rank.label;
}

export function entryAria(e: BoardEntry): string {
  return `${e.place}. ${headedByUsername(e.team_name, e.username) ? usernameLabel(e.username) : e.team_name}${e.is_you ? " (you)" : ""}, ${e.rank.label}, ${e.points} points`;
}

export function boardNote(res: Pick<LeaderboardResponse, "scope" | "season">): string {
  return res.scope === "season" && res.season ? `Season ${res.season.number}` : "Best rank ever reached";
}

/** True when the answer has a person to show or says nobody has a result yet. */
export function boardIsEmpty(res: Pick<LeaderboardResponse, "entries" | "you">): boolean {
  return (res.entries ?? []).length === 0 && !res.you;
}

export function profileHref(publicId: string): string {
  return `/sim-leagues/profile/${encodeURIComponent(publicId)}`;
}

// ------------------------------------------------------------------------------------------------------- the profile

export function finishShort(result: string | null | undefined): string {
  if (!result) return PROFILE_NONE_YET;
  if (result === "champion") return "Champion";
  if (result === "runner_up") return "Runner-up";
  if (result === "semifinal") return "Semifinal";
  return String(result).startsWith("lost_round") ? "Playoffs" : PROFILE_NONE_YET;
}

export function profileStats(p: PublicProfile): { key: string; label: string; value: string; grade?: string }[] {
  return [
    { key: "leagues", label: "Leagues", value: String(p.leagues_finished) },
    { key: "titles", label: "Titles", value: String(p.titles) },
    { key: "finish", label: "Best finish", value: finishShort(p.best_finish?.result) },
    { key: "grade", label: "Best grade", value: p.best_grade ?? PROFILE_NONE_YET, ...(p.best_grade ? { grade: p.best_grade } : null) },
  ];
}

/** Daily Seasons played and daily titles, only when there are any (a person who never played one sees nothing extra). */
export function profileDailyStats(p: Pick<PublicProfile, "daily_finished" | "daily_titles">): { key: string; label: string; value: string }[] {
  const played = p.daily_finished ?? 0;
  if (played < 1) return [];
  return [
    { key: "daily", label: "Daily Seasons", value: String(played) },
    { key: "daily-titles", label: "Daily titles", value: String(p.daily_titles ?? 0) },
  ];
}

export function badgeCountText(n: number): string {
  return `${n} earned`;
}

export function badgeDateLine(b: Pick<ProfileBadge, "date" | "rank">): string {
  return monthYear(b.date);
}

export function visibleBadges(badges: ProfileBadge[], expanded: boolean): ProfileBadge[] {
  return expanded ? badges : badges.slice(0, BADGE_PREVIEW);
}

/** Another person's visible name, not yet reported by this viewer. */
export function canReportProfile(p: Pick<PublicProfile, "is_you" | "name_hidden" | "report">): boolean {
  return !p.is_you && !p.name_hidden && !!p.report && !p.report.already_reported;
}

/** The viewer already reported this name. The name reads "Hidden name" for them once they have, so this cannot depend on it being visible. */
export function reportedProfile(p: Pick<PublicProfile, "is_you" | "report">): boolean {
  return !p.is_you && !!p.report && p.report.already_reported;
}
