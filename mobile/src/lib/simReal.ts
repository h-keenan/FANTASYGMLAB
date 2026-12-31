// Twin file: web-next/src/lib/simReal.ts and mobile/src/lib/simReal.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim friends leagues on REAL NFL players and real scores (server flag REAL_LEAGUES_ENABLED). A real league uses the same screens as the
// sim friends league: this file only maps the real routes (/v1/sim/real-leagues*) onto the lobby shapes those screens read, and holds the few words
// that are about the NFL calendar. Backend: modules/sim/real_league.py, real_league_api.py, real_week.py.
import type { FriendOptions } from "./simFriendLeague.ts";
import type { SimLobby, SimLobbyEnvelope } from "./simLobby.ts";

export const REAL_KIND_TITLE = "Kind of league";
export const REAL_KIND_SIM = "Sim season";
export const REAL_KIND_REAL = "Real NFL season";
export const REAL_KIND_SIM_NOTE = "Simulated weeks you play on your own pace.";
export const REAL_KIND_REAL_NOTE = "Real NFL players and real scores, one week at a time.";
export const REAL_CHIP = "NFL weeks";
export const REAL_NEW_TITLE = "New real NFL league";
export const REAL_NO_LIVE = "There is no live play-by-play. Points appear after games finish, usually a few hours later or the next morning, and stay provisional until the week settles on Wednesday.";
export const REAL_ATTRIBUTION = "Player stats and schedules: nflverse (https://www.nflverse.com/), CC BY 4.0.";
export const REAL_AI_NOTE = "Empty seats are played by AI GMs, and every AI GM is labelled.";
export const REAL_RULES_TITLE = "How the season works";
export const REAL_AGE_NEEDED = "Tell us your birth month and year to go on.";
export const REAL_NO_MONEY = "Real NFL leagues are for friends. There is no money, no public lobby and no chat.";

/** The choice only appears when the server answers the real options and says a league can be made now. */
export interface RealOptions {
  ok: boolean;
  reason: string;
  message?: string;
  season: number;
  open: boolean;
  why_not: string;
  is_premium: boolean;
  can_create: boolean;
  free_season_used: boolean;
  upsell?: { title: string; body: string } | null;
  first_kickoff_at: string | null;
  age_known: boolean;
  min_age: number;
  name_max: number;
  team_name_max: number;
  default_teams: number;
  team_counts: number[];
  fields: FriendOptions["fields"];
  defaults: FriendOptions["defaults"];
  not_available: FriendOptions["not_available"];
  layouts: Record<string, Record<string, RealLayout>>;
}

export interface RealRule {
  key: string;
  text: string;
}

export interface RealLayout {
  teams: number;
  regular_weeks: number;
  playoff_teams: number;
  first_playoff_week: number;
  last_week: number;
  byes: number;
  text: string;
  rules: RealRule[];
}

export interface RealBlock {
  season: number;
  layout: RealLayout;
  status: "filling" | "started" | "expired" | "waiting_for_schedule";
  first_kickoff_at: string | null;
  can_start_until: string | null;
  min_age: number;
  message?: string;
}

/** The real lobby as the server sends it: the friend lobby without the week length, plus the `real` block. */
type Preview = "members" | "is_host" | "is_member" | "started" | "can_start" | "ai_seats";
export type RealLobbyRaw = Omit<SimLobby, "week_hours" | "week_label" | "season_days" | "visibility" | Preview> & Partial<Pick<SimLobby, Preview>> & {
  real: RealBlock;
  ai_label?: string;
  ai_note?: string;
  joinable?: boolean;
  why_not?: string;
};

export interface RealEnvelope {
  ok: boolean;
  reason: string;
  message?: string;
  fields?: string[];
  is_premium?: boolean;
  upsell?: { title: string; body: string } | null;
  real_league?: RealLobbyRaw;
  leagues?: { code: string; name: string; season: number; teams: number; seats_filled: number; started: boolean; is_commissioner: boolean; league_id: string | null }[];
}

/** A lobby shaped for the sim lobby screens (week length 0: the chip says NFL weeks), with the real block kept on it. */
export type RealLobby = SimLobby & { real: RealBlock; real_kind: true };

export function realLobby(raw: RealLobbyRaw): RealLobby {
  const seatsOpen = typeof raw.seats_open === "number" ? raw.seats_open : Math.max(0, raw.teams - raw.seats_filled);
  // A stranger's preview has no member list and no flags: they read as "not a member, nothing started".
  return {
    ...raw, members: raw.members ?? [], is_host: raw.is_host ?? false, is_member: raw.is_member ?? false, started: raw.started ?? false, can_start: raw.can_start ?? false,
    ai_seats: raw.ai_seats ?? Math.max(0, raw.teams - raw.seats_filled), seats_open: seatsOpen, visibility: "invite", week_hours: 0, week_label: REAL_CHIP, season_days: 0, real_kind: true,
  };
}

/** An answer of a real route as the envelope the lobby screens already read (`lobby`). */
export function realEnvelope(res: RealEnvelope): SimLobbyEnvelope {
  const { real_league, ...rest } = res;
  return { ...rest, ...(real_league ? { lobby: realLobby(real_league) } : {}) } as SimLobbyEnvelope;
}

export function isRealLobby(lobby: unknown): lobby is RealLobby {
  return Boolean(lobby && typeof lobby === "object" && (lobby as { real_kind?: unknown }).real_kind === true);
}

/** The shared code of a real league: a 0, then 10 letters and digits (server: real_league.py CODE_PREFIX, CODE_LENGTH). */
export const REAL_CODE_PREFIX = "0";
export const REAL_CODE_LENGTH = 11;

/** Real codes start with 0, which no sim lobby code does, so a code alone says which kind it is. */
export function isRealCode(code: string): boolean {
  return code.startsWith(REAL_CODE_PREFIX);
}

/** The lobby page is the sim lobby page: the code decides which kind it is. */
export function realLobbyPath(code: string): string {
  return `/sim-lobby/${encodeURIComponent(code)}`;
}

export function realOptionsOn(options: RealOptions | null | undefined): options is RealOptions {
  return Boolean(options && options.ok !== false && !options.reason && Array.isArray(options.fields) && Array.isArray(options.team_counts));
}

/** Friend settings the create form already draws, from the real options (the week length does not exist here). */
export function realFriendOptions(options: RealOptions): FriendOptions {
  return { fields: options.fields, team_counts: options.team_counts, week_hours: [], defaults: options.defaults, not_available: options.not_available };
}

export function realLayoutFor(options: RealOptions, teams: number, playoffTeams?: number): RealLayout | null {
  const sizes = options.layouts[String(teams)];
  if (!sizes) return null;
  return (playoffTeams ? sizes[String(playoffTeams)] : undefined) ?? Object.values(sizes)[0] ?? null;
}

/** Why a real league cannot be made right now, in plain words (null when it can). */
export function realCreateBlock(options: RealOptions): string | null {
  if (!options.open) return options.message || "A real NFL league cannot be made right now.";
  if (!options.can_create) return options.why_not === "lobby_limit_reached" && options.message ? options.message : "Making a real NFL league needs Pro. Joining one is free.";
  return null;
}

/** The create card of a real league: Pro makes it, joining is free. */
export function realCreateCard(options: Pick<RealOptions, "can_create" | "upsell"> & Partial<Pick<RealOptions, "why_not" | "message" | "is_premium">>): { title: string; note: string; line: string | null; needsPro: boolean } {
  if (options.why_not === "lobby_limit_reached") {
    return { title: "You run the most leagues your plan allows", note: options.message || "Finish a league, hand the Commissioner role on, or delete one that has not started.", line: null, needsPro: !options.is_premium };
  }
  if (options.can_create) return { title: "Create a league", note: "Pro makes the league. Joining is free for everyone.", line: null, needsPro: false };
  return { title: "Creating a league needs Pro", note: "Joining is free. Making a real NFL league needs Pro.", line: options.upsell?.body ?? null, needsPro: true };
}

export function realJoinLink(site: string, code: string): string {
  return `${site}/join/${code}`;
}

export function realShareMessage(lobby: { name: string; code: string }, site: string): string {
  return `Join my real NFL league ${lobby.name} on FantasyDesk. Code ${lobby.code}: ${realJoinLink(site, lobby.code)}`;
}

/** One line for the lobby: when the league has to start by. */
export function realStartLine(real: RealBlock): string {
  if (real.status === "expired") return real.message || "This league did not start before the season kicked off.";
  if (real.status === "waiting_for_schedule") return "The NFL schedule is not out yet, so the league can start once it is.";
  return real.can_start_until ? `The league starts before the first kickoff on ${realKickoffText(real.can_start_until)}.` : "The league starts before the first kickoff.";
}

const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "Sun 1:00 PM" in the viewer's own time zone. */
export function realKickoffText(iso: string | null | undefined): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const h = at.getHours();
  return `${DAY[at.getDay()]} ${h % 12 || 12}:${String(at.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** What one player's real week says on a lineup row: locked with the kickoff, a bye, or when he locks. Null for a simulated league's player. */
export interface RealPlayerWeek {
  kickoff_at?: string | null;
  locked?: boolean;
  bye?: boolean;
  nfl_status?: string;
  points_state?: "not_played" | "provisional" | "final";
  points?: number | null;
}

export function realLockLine(p: RealPlayerWeek | null | undefined): string | null {
  if (!p || (p.locked === undefined && p.bye === undefined)) return null;
  if (p.bye) return "Bye week";
  if (p.locked) return p.kickoff_at ? `Locked since kickoff, ${realKickoffText(p.kickoff_at)}` : "Locked";
  return p.kickoff_at ? `Locks at kickoff, ${realKickoffText(p.kickoff_at)}` : "Kickoff time not set yet";
}

/**
 * The ONE second line of a lineup or list row in a real league: when he plays and whether he is locked, or his points once his game is played.
 * "Sun 12:00 PM · Locked", "Sun 12:00 PM", "Bye", "4.3 pts, not final yet", "4.3 pts". Null when the row has no real week (a draft row).
 */
export function realRowLine(p: RealPlayerWeek | null | undefined): string | null {
  if (!p || (p.locked === undefined && p.bye === undefined)) return null;
  if (p.bye) return "Bye";
  if (p.points_state === "provisional" || p.points_state === "final") {
    const pts = typeof p.points === "number" ? `${p.points.toFixed(1)} pts` : "Played";
    return p.points_state === "provisional" ? `${pts}, not final yet` : pts;
  }
  const when = realKickoffText(p.kickoff_at);
  if (p.locked) return when ? `${when} · Locked` : "Locked";
  return when || "Kickoff not set";
}

export function realPointsLine(p: RealPlayerWeek | null | undefined): string | null {
  if (!p || p.points_state === undefined) return null;
  if (p.points_state === "not_played") return "Not played yet";
  const pts = typeof p.points === "number" ? `${p.points.toFixed(1)} points` : "Points are in";
  return p.points_state === "provisional" ? `${pts}, provisional` : pts;
}

/** The week's state the server sends on every real answer (`real_week`). */
export interface RealWeekState {
  week: number;
  /** The NFL season the league plays (named from the server, never a fixed year in a screen). */
  season?: number;
  /** One short line about right now. */
  short?: string;
  first_kickoff_at?: string | null;
  phase: "before_kickoff" | "games" | "waiting_for_settle" | "settling" | "schedule_pending";
  text: string;
  points_note: string;
  attribution: string;
  live_scores: false;
  claims_run_text?: string;
  claims_run_at?: string;
  settles_at?: string | null;
  waiting: string[];
  free_pickups?: boolean;
}

/** The time words of a real league are written here from the server's moments, in the viewer's own time zone (never the server's Eastern text). */
function whenText(iso: string | null | undefined): string {
  return realKickoffText(iso);
}

/** One short line about right now: "Week 6 games are on. Points show after each game." */
export function realWeekShort(state: RealWeekState | null | undefined): string {
  if (!state) return "";
  if (state.phase === "before_kickoff" && state.first_kickoff_at && whenText(state.first_kickoff_at)) return `Week ${state.week} starts ${whenText(state.first_kickoff_at)}. Players lock at their own kickoff.`;
  return state.short || state.text;
}

/** The longer sentence of the same moment, with the times in the viewer's zone. */
function realWeekText(state: RealWeekState): string {
  if (state.phase === "before_kickoff" && state.first_kickoff_at && whenText(state.first_kickoff_at)) return `Week ${state.week} starts ${whenText(state.first_kickoff_at)}. Each player locks when his own game kicks off.`;
  if (state.phase === "waiting_for_settle" && state.settles_at && whenText(state.settles_at)) return `All of week ${state.week}'s games are over. Points are provisional until it settles ${whenText(state.settles_at)}.`;
  return state.text;
}

/** When the weekly claims run, in the viewer's zone ("Claims run Wed 6:00 AM, right after week 6 settles."). */
export function realClaimsText(state: RealWeekState | null | undefined): string {
  if (!state) return "";
  if (state.claims_run_at && whenText(state.claims_run_at)) return `Claims run ${whenText(state.claims_run_at)}, right after week ${state.week} settles. Players nobody owns can be added until their own game kicks off. A player who was just dropped, or whose game has started, stays on waivers until the next run.`;
  return state.claims_run_text ?? "";
}

/** The lines "How it works" shows, in order; empty when the answer has no real week (a simulated league). */
export function realWeekLines(state: RealWeekState | null | undefined): string[] {
  if (!state) return [];
  return [realWeekText(state), ...(state.waiting ?? []), state.points_note, realClaimsText(state)].filter(Boolean);
}

/** The two tiles under a real player's name: this week (kickoff, lock, bye, out) and the season so far. No projection, range or ADP exists. */
export function realHeroTiles(player: RealPlayerWeek & { status?: string; out_weeks?: number; season_points?: number | null; games?: number | null }): { label: string; value: string; note: string; percentile: null }[] {
  const out = player.status === "out" || player.nfl_status === "Out" || player.nfl_status === "Injured reserve";
  const week = out
    ? { label: "This week", value: "Out", note: player.nfl_status ?? "Not playing", percentile: null }
    : player.bye
      ? { label: "This week", value: "Bye", note: "Not playing", percentile: null }
      : player.locked
        ? { label: "This week", value: "Locked", note: realKickoffText(player.kickoff_at) || "His game has started", percentile: null }
        : { label: "This week", value: realKickoffText(player.kickoff_at) || "To be set", note: "Locks at kickoff", percentile: null };
  const games = player.games ?? 0;
  const season = { label: "This season", value: (player.season_points ?? 0).toFixed(1), note: `${games} ${games === 1 ? "game" : "games"}`, percentile: null };
  return [week, season];
}

/** The small figure above a player in a head-to-head row of a real league: his points once his game is final, else a plain "Not yet". */
export function simSidePoints(player: { points?: number | null } | null | undefined): string {
  return typeof player?.points === "number" ? player.points.toFixed(1) : "Not yet";
}

/** The foot of a real league's season review: it is the real season, not a game. */
export function realSeasonNote(regularWeeks: number): string {
  return `Your real league's season: ${regularWeeks} weeks plus playoffs, scored from nflverse stats.`;
}
