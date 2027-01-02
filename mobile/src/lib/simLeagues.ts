// Twin file: web-next/src/lib/simLeagues.ts and mobile/src/lib/simLeagues.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Shared ("ranked") Fantasy Sim leagues: the response types of /v1/sim/leagues*, the words the pages use, the countdown, the
// command ids, the page state mapping and the lineup editing rules. Pure, no React. Backend: modules/sim/league_*.py.
// Only what the server sends is shown. Ranks, the leaderboard and public profiles live in simLeagueRanks.ts.
import { simGradeCompare, type SimGradeInput } from "./simGrade.ts";
import type { ChatAvailability } from "./simChat.ts";
import type { DraftPlan } from "./simLeagueDraft.ts";
import type { FriendLeagueExtras } from "./simFriendLeague.ts";
import type { LeagueWire } from "./simFriendWaivers.ts";
import type { TradeCounters } from "./simFriendTrades.ts";
import type { LeagueResult } from "./simLeagueRanks.ts";
import type { ReactionsBlock } from "./simReactions.ts";
import { simHeadshotId, simSlotAccepts, simSlotLabels, type SimPos, type SimSlot } from "./simGame.ts";

// ----------------------------------------------------------------------------------------------------------- types

export type LeagueStatus = "open" | "playing" | "complete" | "cancelled";

export interface LeagueEnvelope {
  ok: boolean;
  reason: string;
  message?: string;
}

/** The one small rule change of a rank season (server owned, frozen into the league when it is made). A league without one sends none. */
export interface LeagueTwist {
  id: string;
  name: string;
  text: string;
}

/** A friends league that has finished, for the signed-in person only: their place, out of how many, and the champion's team name. Absent otherwise. */
export interface LeagueFinish {
  place: number;
  of: number;
  champion: string;
  won: boolean;
}

export interface LeagueSummary {
  id: string;
  name: string;
  ranked: boolean;
  status: LeagueStatus;
  teams: number;
  season_days: number;
  cadence_hours: number;
  people: number;
  ai_seats: number;
  seats_open: number;
  opens_at: string | null;
  starts_at: string | null;
  game_time_utc: string;
  is_member: boolean;
  team_name: string | null;
  /** Your team id in this league (its fixed seat): the crest takes its colour from it. Null when you are not in it. */
  team_id?: string | null;
  /** Only while the league has no team ids yet (it was made, its seats are not dealt): the slot your team will keep as its id. */
  crest_slot?: number | null;
  name_hidden: boolean;
  day: number;
  next_due_at: string | null;
  /** "friends" for a league made from a friend lobby, "gauntlet" for a pool of The Gauntlet; a ranked league has none of the three. */
  kind?: "friends" | "gauntlet";
  /** A league on real NFL players and scores. */
  real?: boolean;
  week_label?: string;
  paused?: boolean;
  /** Ranked leagues only: this league's season twist, announced before anybody joins. Absent when the league has none. */
  twist?: LeagueTwist | null;
  finish?: LeagueFinish;
}

/** One plain line for a finished league's row, or "" when the server sent no finish (the row then says "Finished"). */
export function leagueFinishLine(f: LeagueFinish | undefined): string {
  if (!f || !f.champion || !(f.place >= 1)) return "";
  return f.won ? "You won it all" : `You finished ${ordinal(f.place)} of ${f.of}. Champion: ${f.champion}`;
}

export interface LeagueOptions extends LeagueEnvelope {
  season_days: number;
  teams: number;
  team_name_max: number;
  commands_close_minutes: number;
  report_reasons: string[];
}

export interface LeagueListResponse extends LeagueEnvelope {
  leagues?: LeagueSummary[];
  /** false = Ranked is switched off here and only friends leagues run: no page may promise a sign-up. Absent while Ranked is on. */
  ranked_open?: boolean;
}

export interface LeagueJoinResponse extends LeagueEnvelope {
  league?: LeagueSummary | null;
}

export interface LeagueSeat {
  seat: number;
  kind: "person" | "ai";
  name: string | null;
  is_you: boolean;
  name_hidden: boolean;
  /** The person's username when USERNAMES_ENABLED and they have one; "Player" when it is hidden for you. */
  username?: string;
}

export interface LeagueLobby {
  seats: LeagueSeat[];
  people: number;
  ai_seats: number;
}

export interface LeagueStanding {
  rank: number;
  team_id: string;
  name: string;
  wins: number;
  losses: number;
  ties: number;
  pf: number;
  pa: number;
  streak: string | null;
  playoff_seed: number | null;
  playoff_status: string | null;
  is_you: boolean;
  is_person: boolean;
  /** The person's username when USERNAMES_ENABLED and they have one; "Player" when it is hidden for you. */
  username?: string;
}

export interface LeagueDayInfo {
  id: string;
  name: string;
  status: LeagueStatus;
  ranked: boolean;
  season_days: number;
  day: number;
  week: number;
  phase: "regular" | "playoffs" | "knockout" | "complete";
  game_time_utc: string;
  next_due_at: string | null;
  commands_close_at: string | null;
  champion: string | null;
  champion_team_id: string | null;
  kind?: "friends" | "gauntlet";
  /** A league on real NFL players and scores. */
  real?: boolean;
  cadence_hours?: number;
  week_label?: string;
  /** A friend league its commissioner paused: no game time (`next_due_at` is null) until it resumes. */
  paused?: boolean;
  /** How many teams make the playoffs (the server's number; never counted from seeds). */
  playoff_teams?: number;
  twist?: LeagueTwist | null;
}

export interface LeagueTonight {
  kind: "game" | "bye" | "eliminated" | "knockout";
  opponent: { team_id: string; name: string; is_person: boolean } | null;
  home?: boolean;
}

export interface LeagueLastResult {
  week: number;
  kind: string;
  you: { opponent: string; your_pts: number; opp_pts: number; result: "win" | "loss" | "tie" } | null;
}

/** What the server says about a person who missed a week in a friends league (modules/sim/league_views.py `away_info`). */
export interface LeagueAway {
  /** Weeks missed in a row. Any move of yours (a lineup, a claim, a cut, a trade, or "I'm here") puts it back to 0 at once; only looking does not. */
  missed: number;
  /** An AI GM runs the team after this many missed weeks in a row. */
  after: number;
  /** The commissioner's "AI GM takes over" switch. */
  takeover: boolean;
  /** An AI GM is really moving the team (it is on autopilot and the switch is on, or the commissioner handed it over). */
  ai_runs: boolean;
  taken_over: boolean;
}

export interface LeagueDayResponse extends LeagueEnvelope {
  league: LeagueDayInfo;
  you: {
    team_id: string | null;
    team_name: string | null;
    name_hidden: boolean;
    mode: "human" | "autopilot" | null;
    roster_size: number;
    record: LeagueStanding | null;
    /** A friends league in play: how many of your starting slots are empty, hurt or on a bye. Absent when none. */
    lineup_gaps?: number;
    /** A friends league: you missed a week, or an AI GM already runs your team. Absent otherwise (and on an older server). */
    away?: LeagueAway;
  };
  tonight: LeagueTonight | null;
  last_result: LeagueLastResult | null;
  standings: LeagueStanding[];
  /** Quick reactions (modules/sim/league_reactions.py): only present when the server has the feature on. */
  reactions?: ReactionsBlock;
}

export interface LeagueLobbyResponse extends LeagueEnvelope {
  league: LeagueSummary;
  lobby: LeagueLobby;
}

/** What GET /leagues/{id} answers: a lobby for a league not started (or cancelled), the day page once it plays. */
export interface LeagueHomeResponse extends LeagueEnvelope {
  league?: LeagueSummary | LeagueDayInfo;
  lobby?: LeagueLobby;
  you?: LeagueDayResponse["you"];
  tonight?: LeagueTonight | null;
  last_result?: LeagueLastResult | null;
  standings?: LeagueStanding[];
  /** On a finished ranked league: null (does not count), {ready:false} until written, else the full result (lib/simLeagueRanks.ts). */
  result?: LeagueResult | null;
  /** Only on a friend league: host, settings in words and the change log. */
  friend?: FriendLeagueExtras;
  /** A league with a live draft not finished: when it starts and where the room is (lib/simLeagueDraft.ts). */
  draft?: DraftPlan;
  /** Only on a friend league with trades between people on: offers to answer, offers out, trades waiting for the commissioner. */
  trades?: TradeCounters;
  reactions?: ReactionsBlock;
  /** Only with league chat switched on: whether this league has a chat. Absent means nothing about chat is shown or asked. */
  chat?: ChatAvailability;
}

export interface LeaguePlayer extends SimGradeInput {
  id: string;
  /** Sleeper player id to fetch a photo with; null for defenses and made-up players. */
  headshot_id?: string | null;
  name: string;
  pos: SimPos;
  team: string;
  status: "healthy" | "out" | "bye";
  weeks_out?: number;
}

export interface LeagueSlot {
  slot: string;
  player: LeaguePlayer | null;
}

export interface LeagueClaim {
  id: string;
  add: LeaguePlayer;
  drop: LeaguePlayer | null;
  start_slot: string | null;
  /** Your own hidden bid, only in a league that bids. */
  bid?: number;
}

export interface LeagueLineupResponse extends LeagueEnvelope {
  week: number;
  slots: LeagueSlot[];
  bench: LeaguePlayer[];
  claims: LeagueClaim[];
  set_by_hand: boolean;
  /** Your place in the claim order or your budget left, only in a league that plays a waiver rule other than the default. */
  wire?: LeagueWire;
}

export interface LeagueDropCandidate extends LeaguePlayer {
  starting: boolean;
  being_dropped: boolean;
}

export interface LeagueFreeAgent extends LeaguePlayer {
  claim_queued: boolean;
}

export interface LeagueCommandResponse extends LeagueEnvelope {
  week?: number;
  duplicate?: boolean;
  next_due_at?: string;
}

export interface LeagueFreeAgentsResponse extends LeagueEnvelope {
  week: number;
  items: LeagueFreeAgent[];
  total: number;
  page: number;
  page_size: number;
  roster: { size: number; limit: number; drop_candidates: LeagueDropCandidate[] };
  wire?: LeagueWire;
}

// ----------------------------------------------------------------------------------------------- page state mapping

export type LeagueScreen = "lobby" | "day" | "final" | "cancelled" | "gone" | "off";

export function isLeaguesOff(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { status?: number }).status === 404;
}

/** True when an answer says the feature or its tables are not there: the page shows nothing to do and no error. */
export function leaguesUnavailable(res: { ok?: boolean; reason?: string } | null | undefined): boolean {
  return !!res && res.ok === false && (res.reason === "sim_storage_unavailable" || res.reason === "gauntlet_unavailable" || res.reason === "card_styles_unavailable");
}

/** The hub shows the entry point only for a clean options answer. A 404 (flag off), missing tables or any failure hide it. */
export function leaguesEntryVisible(res: { ok?: boolean; reason?: string } | null | undefined): boolean {
  return !!res && res.ok === true;
}

export function leagueScreen(res: LeagueHomeResponse | null | undefined): LeagueScreen {
  if (!res || (!res.ok && res.reason === "league_not_found")) return "gone";
  if (!res.ok) return "gone";
  if (res.lobby) return res.league && (res.league as LeagueSummary).status === "cancelled" ? "cancelled" : "lobby";
  const info = res.league as LeagueDayInfo | undefined;
  if (!info || !res.standings) return "gone";
  return info.status === "complete" ? "final" : "day";
}

export function asDay(res: LeagueHomeResponse): LeagueDayResponse | null {
  return res.ok && !res.lobby && res.league && res.you && Array.isArray(res.standings) ? (res as LeagueDayResponse) : null;
}

export function asLobby(res: LeagueHomeResponse): LeagueLobbyResponse | null {
  return res.ok && res.lobby && res.league ? (res as LeagueLobbyResponse) : null;
}

// ------------------------------------------------------------------------------------------------------------- words

export const LEAGUES_TITLE = "Ranked leagues";
/** The list page while Ranked is switched off: only leagues with friends. */
export const MY_LEAGUES_TITLE = "Your leagues";
export const MY_LEAGUES_EMPTY = { title: "You're not in a league", subtitle: "Start one with friends, or join with a code.", action: "Play with friends" };
export const LEAGUES_NOT_OPEN = { title: "Ranked leagues are not open yet", subtitle: "Check back soon." };
export const LEAGUE_TEAM_NAME_MAX = 40;
export const LEAGUE_TEAM_NAME_HINT = "Your Team";
export const LEAGUE_JOIN_NOTE = "Free. AI GMs fill empty seats. Your lineup sets itself if you are away.";
export const LEAGUE_SIGNUP_CLOSED_NOTE = "Sign-up is closed. The league is about to start.";
export const LEAGUE_LOBBY_NOTE = "AI GMs fill every open seat when the league starts.";
export const LEAGUE_REVIEW_LINEUP = "Review lineup";
export const LEAGUE_FIND_PLAYERS = "Find players";
export const LEAGUE_TAKE_BACK = "Take back control";
/** What an AI GM really does with a team (the engine's AI seat: modules/sim/game_engine.py `_week_moves`): the words every banner and the league settings share. */
export const AI_GM_DOES = "sets your lineup, claims and drops players, moves hurt players to the injured list and can trade with AI teams";
export const LEAGUE_AI_RUNNING = `An AI GM is running your team because you were away. It ${AI_GM_DOES}. Take back control to run it yourself. What it already did stays.`;
export const LEAGUE_HELD = "Nobody is running your team because you were away. It makes no pickups, drops or trades until you are back, and its lineup still sets itself. Take back control to run it yourself.";
export const LEAGUE_IM_HERE = "I'm here";
/** The one short line over "Take back control" on a league page while an AI GM (or nobody) runs the seat; the long lists stay in the seat settings. */
export const LEAGUE_AI_RUNNING_SHORT = "An AI GM is running your team.";
export const LEAGUE_HELD_SHORT = "Nobody is running your team while you are away.";
export function awayTakenShortText(away: Pick<LeagueAway, "ai_runs"> | null | undefined): string {
  return away && !away.ai_runs ? LEAGUE_HELD_SHORT : LEAGUE_AI_RUNNING_SHORT;
}

/** The banner for a team an AI GM (or nobody, with the commissioner's switch off) runs because its manager was away. */
export function awayTakenText(away: Pick<LeagueAway, "ai_runs"> | null | undefined): string {
  return away && !away.ai_runs ? LEAGUE_HELD : LEAGUE_AI_RUNNING;
}

/**
 * The calm warning after a missed week, before an AI GM takes the team: null when there is nothing to say (no missed week, the team is
 * already taken, or the commissioner switched "AI GM takes over" off, so nothing is lost by being away).
 */
export function awayWarning(away: LeagueAway | null | undefined): { title: string; line: string; short: string; button: string } | null {
  if (!away || away.taken_over || !away.takeover || away.missed < 1) return null;
  const left = Math.max(1, away.after - away.missed);
  const weeks = left === 1 ? "One more missed week" : `${left} more missed weeks`;
  return {
    title: away.missed === 1 ? "You missed a week" : `You missed ${away.missed} weeks`,
    line: `${weeks} and an AI GM runs your team. It ${AI_GM_DOES}. Tap I'm here, or make any move, to stay in charge.`,
    short: `${weeks} and an AI GM runs your team`,
    button: LEAGUE_IM_HERE,
  };
}
export const LEAGUE_NAME_HIDDEN_NOTE = "Other people see your team as Team N for now. A founder is looking at the name.";
export const LEAGUE_LOAD_ERROR = "This league didn't load. Try again.";
export const LEAGUE_REFRESH_ERROR = "Could not refresh. Showing what we had.";
export const LEAGUE_SEASON_DAYS = 17;
export const LEAGUE_FA_PAGE_SIZE = 25;

const REASONS: Record<string, string> = {
  league_not_found: "We could not find that league.",
  league_full: "That league is full. The next one opens Monday.",
  league_started: "Sign-up is closed. This league has started.",
  already_joined: "You already have a seat in this league.",
  not_member: "You need a seat in this league first.",
  league_not_playing: "This league is not playing right now.",
  week_locked: "Moves are closed until game time passes.",
  week_mismatch: "The week moved on. Pulling the latest.",
  not_in_league: "Time in a shared league moves only on the nightly clock.",
  roster_full: "Your roster is full. Pick a player to drop with this claim.",
  bid_invalid: "Put in a bid as a whole number. 0 is allowed.",
  no_bidding: "This league does not take bids.",
  busy: "Busy right now. Try again.",
  sim_storage_unavailable: "Ranked leagues are not available yet.",
  not_reportable: "That team name can not be reported.",
  league_not_open: "This league is not open for sign-up.",
  leave_from_lobby: "Leave this league from its lobby.",
  removed_from_league: "You were removed from this league. The commissioner can invite you back.",
  left_league: "You are not in this league now. An AI GM runs your old team.",
};

/** The title over the reason when a league page cannot be opened: somebody who was in the league is told so, not "not found". */
export function leagueGoneTitle(reason: string | undefined): string {
  return reason === "removed_from_league" || reason === "left_league" ? "You are not in this league" : "League not found";
}

export function leagueReasonMessage(reason: string, message?: string): string {
  return REASONS[reason] ?? (message && !/^Request failed/.test(message) ? message : "Something went wrong. Try again.");
}

// -------------------------------------------------------------------------------------------------------- the clock

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function parseWhen(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

/** "4d 22h 12m", "3h 5m", "12m", "Under a minute"; "Starting" at zero. Minute granularity on purpose (it is read, not watched). */
export function countdownText(iso: string | null | undefined, nowMs: number): string {
  const at = parseWhen(iso);
  if (at === null) return "";
  const left = at - nowMs;
  if (left <= 0) return "Starting";
  const d = Math.floor(left / DAY);
  const h = Math.floor((left % DAY) / HOUR);
  const m = Math.floor((left % HOUR) / MINUTE);
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m`;
  return m > 0 ? `${m}m` : "Under a minute";
}

/** The local time of a moment in the person's own zone: "9:00 PM EST" (zone and locale injectable for tests). */
export function localTimeText(iso: string | null | undefined, locale?: string, timeZone?: string): string {
  const at = parseWhen(iso);
  if (at === null) return "";
  return new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone }).format(new Date(at));
}

/** "Mon, Jan 4 at 8:00 PM EST" for a start further away than tonight. */
export function localDayTimeText(iso: string | null | undefined, locale?: string, timeZone?: string): string {
  const at = parseWhen(iso);
  if (at === null) return "";
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", month: "short", day: "numeric", timeZone }).format(new Date(at));
  return `${day} at ${localTimeText(iso, locale, timeZone)}`;
}

/** The game time line: "Game time 9:00 PM EST" when it is today (their zone), else with the day. */
export function gameTimeLabel(iso: string | null | undefined, nowMs: number, locale?: string, timeZone?: string): string {
  const at = parseWhen(iso);
  if (at === null) return "";
  const key = (ms: number) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(ms));
  return key(at) === key(nowMs) ? `Game time ${localTimeText(iso, locale, timeZone)}` : `Game time ${localDayTimeText(iso, locale, timeZone)}`;
}

/** The top-right of "This week": "Plays 9:05 AM" today, "Plays Sun 9:05 AM" on another day, in the person's own zone. Empty when unknown. */
export function playsLabel(iso: string | null | undefined, nowMs: number, locale?: string, timeZone?: string): string {
  const at = parseWhen(iso);
  if (at === null) return "";
  const key = (ms: number) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(new Date(ms));
  const time = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(at));
  if (key(at) === key(nowMs)) return `Plays ${time}`;
  const day = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone }).format(new Date(at));
  return `Plays ${day} ${time}`;
}

/** When to read the league again so the page moves on by itself: shortly after game time, then every 30 seconds while the new
 * day has not landed yet (for up to ten minutes). Null when there is nothing to wait for. */
export function refreshDelay(dueIso: string | null | undefined, nowMs: number): number | null {
  const due = parseWhen(dueIso);
  if (due === null) return null;
  const wait = due + 15_000 - nowMs;
  if (wait > 0) return Math.min(wait, 2_000_000_000);
  return -wait < 10 * MINUTE ? 30_000 : null;
}

export function commandsClosed(closeIso: string | null | undefined, nowMs: number): boolean {
  const at = parseWhen(closeIso);
  return at !== null && nowMs >= at;
}

// ------------------------------------------------------------------------------------------------------ the day page

export function dayLine(info: Pick<LeagueDayInfo, "day" | "season_days">): string {
  return `Day ${info.day} of ${info.season_days}`;
}

/** How many teams of a Gauntlet pool go on: the rows the server marked `in` (it is 2 today; never counted from seeds). */
export function poolAdvanceCount(rows: Pick<LeagueStanding, "playoff_status">[]): number {
  return rows.filter((r) => r.playoff_status === "in").length || 2;
}

/** What the table is about: how many teams go on while the regular season runs, else the phase. */
export function standingsNote(day: Pick<LeagueDayResponse, "league" | "standings">): string {
  // A Gauntlet pool never plays its own playoffs: the table is the pool stage and the server marks who goes on.
  if (day.league.kind === "gauntlet") return `Top ${poolAdvanceCount(day.standings)} advance`;
  const real = day.league.playoff_teams;
  // A friend league only ever says the server's number; a ranked answer from an older server falls back to the seeds it lists.
  const seeded = typeof real === "number" && real > 0 ? real : day.league.kind === "friends" ? 0 : day.standings.filter((r) => r.playoff_seed !== null).length;
  return day.league.phase === "regular" && seeded > 0 ? `Top ${seeded} make the playoffs` : phaseLabel(day.league.phase);
}

export function phaseLabel(phase: LeagueDayInfo["phase"]): string {
  return phase === "playoffs" ? "Playoffs" : phase === "knockout" ? "Knockout nights" : phase === "complete" ? "Season complete" : "Regular season";
}

export function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 > 3 ? 0 : n % 10] ?? "th"}`;
}

export function recordText(r: Pick<LeagueStanding, "wins" | "losses" | "ties">): string {
  return r.ties > 0 ? `${r.wins}-${r.losses}-${r.ties}` : `${r.wins}-${r.losses}`;
}

export function chipLines(day: LeagueDayResponse): string[] {
  const rec = day.you.record;
  return [dayLine(day.league), phaseLabel(day.league.phase), rec ? `${ordinal(rec.rank)}, ${recordText(rec)}` : ""].filter(Boolean);
}

export function tonightText(t: LeagueTonight | null): { title: string; note: string } {
  if (!t) return { title: "No game tonight", note: "" };
  if (t.kind === "bye") return { title: "Bye night", note: "Your team rests tonight." };
  if (t.kind === "eliminated") return { title: "Season over for your team", note: "You are out of the playoffs." };
  if (t.kind === "knockout") return { title: "Knockout night", note: "Your lineup is scored against every pool tonight. The best scores go on." };
  return { title: t.opponent ? `${t.home ? "vs" : "at"} ${t.opponent.name}` : "Game night", note: "" };
}

export function lastNightText(last: LeagueLastResult | null): { title: string; note: string } | null {
  if (!last?.you) return null;
  const { result, your_pts, opp_pts, opponent } = last.you;
  const word = result === "win" ? "won" : result === "loss" ? "lost" : "tied";
  return { title: `Last night: ${word} ${your_pts} to ${opp_pts}`, note: `vs ${opponent}` };
}

export function lineupStatusLine(day: LeagueDayResponse, closed: boolean): string {
  if (day.you.mode === "autopilot") return awayTakenText(day.you.away);
  if (closed) return "Moves are closed until game time passes.";
  return "Set your lineup before game time. It sets itself if you are away.";
}

export function seatIsAi(day: Pick<LeagueDayResponse, "you">): boolean {
  return day.you.mode === "autopilot";
}

export function finishLine(day: LeagueDayResponse): string {
  const rec = day.you.record;
  if (day.league.champion_team_id && day.league.champion_team_id === day.you.team_id) return "You won the title";
  const when = day.league.champion_team_id ? " in the regular season" : ""; // with a champion the table's place is not how the season ended
  return rec ? `You finished ${ordinal(rec.rank)} of ${day.standings.length}${when}` : "Season complete";
}

export function championLine(day: LeagueDayResponse): string {
  return day.league.champion ? `Champion: ${day.league.champion}` : "";
}

// ------------------------------------------------------------------------------------------------------ lists and seats

export function seatsLine(l: Pick<LeagueSummary, "people" | "teams">): string {
  return `${l.people} of ${l.teams} seats taken`;
}

export function mixLine(l: Pick<LeagueSummary, "people" | "ai_seats">): string {
  return `${l.people} ${l.people === 1 ? "person" : "people"} + ${l.ai_seats} AI GM${l.ai_seats === 1 ? "" : "s"}`;
}

export type LeagueGroups = { current: LeagueSummary[]; past: LeagueSummary[]; open: LeagueSummary[] };

/** Splits the two list answers: leagues you are in (open or playing first, then finished), and this week's sign-up you are not in yet. */
export function groupLeagues(mine: LeagueSummary[], open: LeagueSummary[]): LeagueGroups {
  const current = mine.filter((l) => l.status === "open" || l.status === "playing");
  const past = mine.filter((l) => l.status === "complete" || l.status === "cancelled");
  const mineIds = new Set(mine.map((l) => l.id));
  return { current, past, open: open.filter((l) => !mineIds.has(l.id)) };
}

/** A twist worth drawing: both a name and a sentence. An old league whose twist this app does not know still shows what its row stored; none, nothing. */
export function twistOf(t: LeagueTwist | null | undefined): LeagueTwist | null {
  return t && typeof t.name === "string" && t.name && typeof t.text === "string" && t.text ? t : null;
}

/** One line for a join card or a rank page: "Superflex: One extra starting spot ...". Empty when there is no twist. */
export function twistLine(t: LeagueTwist | null | undefined): string {
  const found = twistOf(t);
  return found ? `${found.name}: ${found.text}` : "";
}

export function summaryLine(l: LeagueSummary, nowMs: number): string {
  if (l.status === "open") return `Starts in ${countdownText(l.starts_at, nowMs)}`;
  if (l.status === "playing") return `Day ${Math.min(l.season_days, Math.max(1, l.day + 1))} of ${l.season_days}`;
  if (l.status === "cancelled") return "Cancelled, not enough people";
  return "Season complete";
}

/** Sign-up closes a minute before the start (the server rule), so the button goes away just before it would be refused. */
export function signupClosed(l: Pick<LeagueSummary, "status" | "starts_at">, nowMs: number): boolean {
  const start = parseWhen(l.starts_at);
  return l.status !== "open" || (start !== null && nowMs >= start - 60_000);
}

export function joinBlock(l: Pick<LeagueSummary, "status" | "seats_open" | "is_member" | "starts_at">, nowMs: number): string | null {
  if (l.is_member) return null;
  if (signupClosed(l, nowMs)) return REASONS.league_started;
  return l.seats_open <= 0 ? REASONS.league_full : null;
}

export function cleanTeamName(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, LEAGUE_TEAM_NAME_MAX);
}

// ------------------------------------------------------------------------------------------------------------ reports

export const REPORT_REASON_LABELS: Record<string, string> = {
  offensive: "Offensive",
  sexual: "Sexual",
  hate: "Hateful",
  harassment: "Harassment",
  impersonation: "Pretending to be someone",
  spam: "Spam",
  other: "Something else",
};
export const REPORT_REASON_ORDER = ["offensive", "sexual", "hate", "harassment", "impersonation", "spam", "other"] as const;
export const REPORT_OPEN = "Report a team name";
export const REPORT_PICK_TEAM = "Which name is a problem?";
export const REPORT_DONE = "Thanks. You will not see that name again. A founder will look at it.";

/** Only another person's row can be reported: never an AI team, never yourself. */
export function canReportRow(row: Pick<LeagueStanding, "is_person" | "is_you">): boolean {
  return row.is_person && !row.is_you;
}

export function reportBody(teamId: string, reason: string): { team_id: string; reason: string } {
  return { team_id: teamId, reason };
}

// --------------------------------------------------------------------------------------------------------- commands

export type LeagueCommand =
  | { kind: "check_in" }
  | { kind: "lineup"; slots: [string, string | null][] }
  | { kind: "claim"; add: string; drop?: string | null; start_slot?: string | null; bid?: number }
  | { kind: "cancel_claim"; id: string }
  | { kind: "cut"; player: string }
  | { kind: "my_settings"; ai_cover?: boolean; ai_trades?: boolean; best_lineup?: boolean; autosub?: boolean }
  /** Autosub: the bench player (or null for automatic) who fills in for one starter. */
  | { kind: "backup"; starter: string; backup: string | null }
  | { kind: "untouchable"; player: string; on: boolean }
  /** A real NFL league with free pickups on: a player nobody owns joins at once, until his own game kicks off. */
  | { kind: "pickup"; add: string; drop?: string | null; start_slot?: string | null };

const ID_CHARS = "abcdefghijklmnopqrstuvwxyz0123456789";

/** 8 to 64 letters, digits, - or _ (the server pattern). Random, so two taps of two different intents never share one. */
export function newCommandId(): string {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return "c-" + Array.from(bytes, (b) => ID_CHARS[b % ID_CHARS.length]).join("");
}

/** One id per intent: asking again for the same intent (a retry of the same tap) returns the same id until `settle` says it ended. */
export function createCommandIds(make: () => string = newCommandId) {
  const open = new Map<string, string>();
  return {
    idFor(intent: string): string {
      let id = open.get(intent);
      if (!id) {
        id = make();
        open.set(intent, id);
      }
      return id;
    },
    settle(intent: string): void {
      open.delete(intent);
    },
  };
}

/** Writes that are not tied to one screen's hook (the solo screens' calls into a shared league): one table for the whole app. */
const sendingIds = createCommandIds();

/**
 * Sends one league write under ONE command id per user action. The id is kept until the server answers (done, refused, closed: any
 * answer, also a 4xx), so a write that got no answer (lost connection, a timeout, a 5xx) goes out again under the same id and the server
 * recognises it as the same command and does not run it twice. `intent` names the action (the same tap again is the same intent).
 * A "busy" answer keeps the id too: that is the server asking to be tried again.
 */
export async function sendOnce<T>(intent: string, send: (commandId: string) => Promise<T>, ids = sendingIds): Promise<T> {
  const id = ids.idFor(intent);
  let out: T;
  try {
    out = await send(id);
  } catch (error) {
    const status = (typeof error === "object" && error !== null ? (error as { status?: number }).status : undefined) ?? 0;
    if (status >= 400 && status < 500) ids.settle(intent);
    throw error;
  }
  if ((out as { reason?: string } | null)?.reason !== "busy") ids.settle(intent);
  return out;
}

export function commandBody(cmd: LeagueCommand, expectedWeek: number, commandId: string): Record<string, unknown> {
  return { ...cmd, command_id: commandId, expected_week: expectedWeek };
}

export function commandIntent(cmd: LeagueCommand): string {
  switch (cmd.kind) {
    case "claim":
      return `claim:${cmd.add}:${cmd.drop ?? ""}:${cmd.bid ?? ""}`;
    case "cancel_claim":
      return `cancel:${cmd.id}`;
    case "cut":
      return `cut:${cmd.player}`;
    case "pickup":
      return `pickup:${cmd.add}:${cmd.drop ?? ""}`;
    case "lineup":
      return `lineup:${cmd.slots.map((s) => s.join("=")).join(",")}`;
    case "untouchable":
      return `untouchable:${cmd.player}:${cmd.on}`;
    case "my_settings":
      return `my_settings:${cmd.ai_cover ?? ""}:${cmd.ai_trades ?? ""}:${cmd.best_lineup ?? ""}${cmd.autosub === undefined ? "" : `:${cmd.autosub}`}`;
    case "backup":
      return `backup:${cmd.starter}:${cmd.backup ?? ""}`;
    default:
      return "check_in";
  }
}

export type CommandOutcome =
  | { kind: "done"; duplicate: boolean }
  | { kind: "closed"; message: string }
  | { kind: "week_moved"; message: string }
  | { kind: "refused"; message: string }
  | { kind: "retry"; message: string };

/** What a command answer means for the page. `retry` keeps the command id (the same tap again); every other end settles it. */
export function commandOutcome(res: { ok?: boolean; reason?: string; message?: string; duplicate?: boolean }): CommandOutcome {
  if (res.ok) return { kind: "done", duplicate: res.duplicate === true };
  const message = leagueReasonMessage(res.reason ?? "", res.message);
  if (res.reason === "week_locked") return { kind: "closed", message };
  if (res.reason === "week_mismatch") return { kind: "week_moved", message };
  if (res.reason === "busy") return { kind: "retry", message };
  return { kind: "refused", message };
}

export function commandErrorOutcome(error: unknown, offlineText: string): CommandOutcome {
  const status = (typeof error === "object" && error !== null ? (error as { status?: number }).status : undefined) ?? 0;
  const text = (typeof error === "object" && error !== null ? (error as { message?: string }).message : "") || "";
  if (status === 422) return { kind: "refused", message: text && !/^Request failed/.test(text) ? text : "That was not accepted. Check it and try again." };
  return { kind: "retry", message: offlineText };
}

// ------------------------------------------------------------------------------------------------------ the lineup

export interface LineupEdit {
  slots: LeagueSlot[];
  bench: LeaguePlayer[];
}

export function slotAccepts(slot: string, pos: string): boolean {
  return simSlotAccepts(slot as SimSlot, pos as SimPos);
}

export function slotNames(slots: LeagueSlot[]): string[] {
  return simSlotLabels(slots as unknown as { slot: SimSlot }[]);
}

export function slotCandidates(edit: LineupEdit, index: number): { player: LeaguePlayer; from: "bench" | "slot" }[] {
  const target = edit.slots[index];
  if (!target) return [];
  const out: { player: LeaguePlayer; from: "bench" | "slot" }[] = [];
  for (const p of edit.bench) if (slotAccepts(target.slot, p.pos)) out.push({ player: p, from: "bench" });
  edit.slots.forEach((s, i) => {
    if (i !== index && s.player && slotAccepts(target.slot, s.player.pos)) out.push({ player: s.player, from: "slot" });
  });
  return out.sort((a, b) => simGradeCompare(a.player, b.player));
}

/** Puts a player (or nobody) in a slot. A starter moved from another slot swaps places when the other slot can take the one displaced. */
export function assignSlot(edit: LineupEdit, index: number, player: LeaguePlayer | null): LineupEdit {
  const slots = edit.slots.map((s) => ({ ...s }));
  let bench = [...edit.bench];
  const target = slots[index];
  if (!target) return edit;
  const displaced = target.player;
  if (player && !slotAccepts(target.slot, player.pos)) return edit;
  const other = player ? slots.findIndex((s, i) => i !== index && s.player?.id === player.id) : -1;
  if (player) bench = bench.filter((p) => p.id !== player.id);
  target.player = player;
  if (other >= 0) {
    if (displaced && slotAccepts(slots[other].slot, displaced.pos)) slots[other].player = displaced;
    else {
      slots[other].player = null;
      if (displaced) bench.push(displaced);
    }
  } else if (displaced && displaced.id !== player?.id) bench.push(displaced);
  return { slots, bench };
}

export function lineupPayload(slots: LeagueSlot[]): [string, string | null][] {
  return slots.map((s) => [s.slot, s.player?.id ?? null]);
}

export function lineupDirty(a: LeagueSlot[], b: LeagueSlot[]): boolean {
  return a.length !== b.length || a.some((s, i) => s.slot !== b[i].slot || (s.player?.id ?? null) !== (b[i].player?.id ?? null));
}

/** One short line per starter who will not score, and per empty slot. */
export function lineupWarnings(slots: LeagueSlot[]): string[] {
  const names = slotNames(slots);
  const out: string[] = [];
  slots.forEach((s, i) => {
    if (!s.player) out.push(`${names[i]} is empty.`);
    else if (s.player.status === "out") out.push(`${s.player.name} is out and will score 0.`);
    else if (s.player.status === "bye") out.push(`${s.player.name} is on a bye and will score 0.`);
  });
  return out;
}

/** The id the shared avatar fetches a photo with (null: initials). */
export function leagueHeadshotId(p: Pick<LeaguePlayer, "id" | "headshot_id" | "name" | "pos">): string | null {
  return simHeadshotId(p);
}

export function playerStatusText(p: Pick<LeaguePlayer, "status" | "weeks_out">): string | null {
  if (p.status === "out") return p.weeks_out && p.weeks_out > 0 ? `Out ${p.weeks_out} wk${p.weeks_out === 1 ? "" : "s"}` : "Out";
  return p.status === "bye" ? "Bye" : null;
}

/** Under the player being added, so only the other half needs saying. */
export function claimLine(c: LeagueClaim): string {
  return c.drop ? `Drops ${c.drop.name}` : "Nobody dropped";
}

// -------------------------------------------------------------------------------------------------------- free agents

export const FA_POSITIONS: { key: string; label: string }[] = [
  { key: "", label: "All" },
  { key: "QB", label: "QB" },
  { key: "RB", label: "RB" },
  { key: "WR", label: "WR" },
  { key: "TE", label: "TE" },
  { key: "K", label: "K" },
  { key: "DEF", label: "DEF" },
];

/** The next page to ask for, from what has loaded: never from the last page asked for, so a failed page is asked for again and
 * none is skipped. Null when everything has loaded. */
export function nextFreeAgentPage(loaded: number, total: number, pageSize: number): number | null {
  return loaded >= total || pageSize <= 0 ? null : Math.floor(loaded / pageSize) + 1;
}

/** Adds a page to what has loaded: rows already shown are not doubled when a page is asked for twice. */
export function mergeFreeAgents(have: LeagueFreeAgent[], page: LeagueFreeAgent[]): LeagueFreeAgent[] {
  const seen = new Set(have.map((p) => p.id));
  return [...have, ...page.filter((p) => !seen.has(p.id))];
}

export function rosterFullNote(roster: { size: number; limit: number }): string | null {
  return roster.size >= roster.limit ? `Your roster is full (${roster.size} of ${roster.limit}). Choose a player to drop with this claim.` : null;
}

export function claimedMessage(addName: string, dropName: string | null): string {
  return dropName ? `Claim in for ${addName}. ${dropName} goes if it wins.` : `Claim in for ${addName}.`;
}

export const CLAIMS_NOTE = "Claims are settled at game time, before your lineup is set.";
