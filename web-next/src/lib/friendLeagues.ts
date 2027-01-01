// Twin file: web-next/src/lib/friendLeagues.ts and mobile/src/lib/friendLeagues.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Friends leagues (the beginner path): the words of the "How do you want to play?" step, the old invite view's words and reason sentences,
// join-code helpers and the types of the old /v1/sim/friend-leagues* answers. Pure, no React. The real friends leagues are shared Fantasy Sim
// leagues (lib/simLobby.ts, lib/simLeagues.ts): real NFL players with made up Sim scores, one league for everyone in it. Never promise real NFL scores here.

export type FriendRules = "simple" | "custom";

export interface FriendMember {
  seat: number;
  is_you: boolean;
  is_commissioner: boolean;
  blocked: boolean;
  team_name: string;
  fav_team?: string | null;
  practice_done: boolean;
}

export interface FriendLeague {
  code: string;
  name: string;
  sport: string;
  season?: number | null;
  rules: FriendRules;
  teams: number;
  seats_filled: number;
  seats_open: number;
  ai_seats: number;
  is_commissioner: boolean;
  your_seat: number | null;
  practice: { done: boolean; game_id?: string | null };
  members: FriendMember[];
  created_at?: string | null;
}

export interface FriendUpsell {
  title: string;
  body: string;
}

export interface FriendEnvelope {
  ok: boolean;
  reason: string;
  field?: string;
  league?: FriendLeague | null;
  leagues?: FriendLeague[];
  is_premium?: boolean;
  upsell?: FriendUpsell | null;
}

export interface FriendOptions extends FriendEnvelope {
  can_create: boolean;
  why_not: string;
  age: "13_plus" | "under_13" | null;
  team_counts: number[];
  default_teams: number;
  rules: FriendRules[];
  sports: string[];
  season: number;
  name_max: number;
  team_name_max: number;
  min_age: number;
}

/** The logged-out preview: exactly four facts, no member names. */
export interface FriendPreview {
  ok: boolean;
  reason: string;
  league_name?: string;
  host_first_name?: string;
  seats_filled?: number;
  seats_total?: number;
}

export interface AgeCheckEnvelope {
  ok: boolean;
  reason: string;
  age?: "13_plus" | "under_13" | null;
}

export interface LearnProgressEnvelope {
  ok: boolean;
  reason: string;
  done?: string[];
  lessons?: string[];
}

/** The server answers this with a 200 while the feature is off or its tables are missing: show nothing, break nothing. */
export const FRIEND_UNAVAILABLE = "friend_leagues_unavailable";

export function friendsUnavailable(res: { reason?: string } | null | undefined): boolean {
  return !res || res.reason === FRIEND_UNAVAILABLE;
}

/**
 * What the invite preview answered, from its HTTP status and body. Every sim invite link goes through it first, so it must tell "there are
 * no friends leagues on this server" (404: the route is not there, the link is an ordinary lobby) from "the server did not answer".
 */
export function previewAnswer(status: number, body: unknown): FriendPreview {
  if (body && typeof body === "object" && "ok" in body && "reason" in body) return body as FriendPreview;
  return { ok: false, reason: status === 404 ? FRIEND_UNAVAILABLE : "network" };
}

export const FRIEND_CODE_LENGTH = 6;
export const PRACTICE_NOTE_TITLE = "Real players, made up scores.";
export const PRACTICE_NOTE_BODY =
  "Leagues use real NFL players. The scores come from our Sim, not from real games. Everyone in a league plays in the same one, so every friend sees the same results.";
export const NO_MONEY_NOTE = "No money and no prizes. Just the game.";

export const MODE_TITLE = "How do you want to play?";
export const MODE_BODY = "You can always change this later.";
export const MODE_LEAGUE = {
  title: "Start a league with friends",
  body: "You are the commissioner, which just means you set it up. Friends join with a link.",
  cta: "Get started",
};
export const MODE_JOIN = { title: "Join with a code", body: "A friend sent you a league code" };
export const MODE_PRACTICE = { title: "Practice on my own", body: "A made up season, just you" };
export const MODE_HAVE_LEAGUE = { label: "I already have a league (Sleeper, ESPN, Yahoo...)", note: "Optional. You can connect one any time in Settings." };
export const JOIN_FIND_LABEL = "Find league";

export const JOIN_TEAM_LABEL = "Name your team";
export const JOIN_AGE_NOTE = "You must be 13 or older. We ask your birthday next.";
export const JOIN_SIGN_IN = "I already have an account. Sign in";

export const BIRTHDAY_TITLE = "One quick check";
export const BIRTHDAY_BODY = "You must be 13 or older. Tell us your birth month and year. We use them once to check your age and never keep them.";
export const BIRTHDAY_CTA = "Continue";

export function friendNormalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, FRIEND_CODE_LENGTH);
}

export function friendCodeReady(raw: string): boolean {
  return friendNormalizeCode(raw).length === FRIEND_CODE_LENGTH;
}

/** The code of a join link, from `https://fantasydesk.app/join/K7M2QX`, `fantasygmlab://join/K7M2QX` or a bare path. Null when it is not one. */
export function joinCodeFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /(?:^|\/)join\/(0[A-Za-z0-9]{10}|[A-Za-z0-9]{6})(?:[/?#]|$)/.exec(url);
  return match ? (match[1].startsWith("0") && match[1].length === 11 ? match[1].toUpperCase() : friendNormalizeCode(match[1])) : null;
}

/**
 * The old make-a-league link (app `fantasygmlab://friends/new`, web `/friends/new`). Both now open the real create page (the app's SimLobbyCreate
 * screen, web `/sim-lobby/new`). The how to play step leaves onboarding through the app link.
 */
export const FRIEND_CREATE_APP_URL = "fantasygmlab://friends/new";
/** The real create page on the web (SimLobbyCreate). The old `/friends/new` path redirects here. */
export const FRIEND_CREATE_WEB_PATH = "/sim-lobby/new";

export function isFriendCreateUrl(url: string | null | undefined): boolean {
  return Boolean(url) && /^[a-z][a-z0-9+.-]*:\/\/\/?friends\/new\/?(?:[?#].*)?$/i.test((url ?? "").trim());
}

/** What a friend sees before joining (logged out): "Alex and 2 friends are in. 5 spots left." */
export function previewLine(p: { host_first_name?: string; seats_filled?: number; seats_total?: number }): string {
  const filled = p.seats_filled ?? 0;
  const total = p.seats_total ?? 0;
  const left = Math.max(0, total - filled);
  const host = p.host_first_name || "The commissioner";
  const others = Math.max(0, filled - 1);
  const who = others === 0 ? `${host} is in.` : `${host} and ${others} friend${others === 1 ? " is" : "s are"} in.`;
  return `${who} ${left} spot${left === 1 ? "" : "s"} left. You see the others after you join.`;
}

export function previewTitle(p: { host_first_name?: string; league_name?: string }): string {
  return `${p.host_first_name || "A friend"} invited you to ${p.league_name || "a league"}`;
}

export const PREVIEW_BODY = "A fantasy football league with friends. You pick real players and the higher score each week wins.";

// ---- reasons ----------------------------------------------------------------------------------------------------------
const REASONS: Record<string, string> = {
  friend_leagues_unavailable: "Friends leagues are not available yet.",
  age_check_required: "We need your birth month and year first.",
  age_blocked: "You must be 13 or older to make or join a league.",
  premium_required: "Making a league needs Pro. Joining is free.",
  lobby_limit_reached: "You already run the most leagues your plan allows. A league stops counting when its season ends. You can also hand the Commissioner role on, or delete a league that has not started.",
  league_not_found: "That code does not match a league. Check it and try again.",
  not_member: "You need a seat in this league first.",
  already_joined: "You already have a seat in this league.",
  removed_from_league: "The commissioner removed you from this league, so you cannot rejoin it.",
  league_full: "That league is full.",
  team_name_taken: "Someone already uses that team name. Pick another.",
  host_cannot_leave: "You are the commissioner. Close the league instead of leaving it.",
  not_commissioner: "Only the commissioner can do that.",
  seat_empty: "That spot is empty.",
  cannot_remove_self: "You cannot remove yourself. Leave or close the league instead.",
  cannot_target_self: "You cannot do that to yourself.",
  practice_in_progress: "Your practice draft is being set up. Try again in a moment.",
  rate_limited: "Too many tries. Wait a little and try again.",
  game_limit_reached: "You have the most practice games your plan allows. Delete one to start another.",
  sim_busy: "The practice game is busy. Try again in a moment.",
  premium_sim_required: "This needs Pro.",
};

export function friendReasonMessage(reason: string, field?: string): string {
  if (reason === "name_not_allowed") return field === "team_name" ? "Pick a different team name. That one is not allowed." : "Pick a different league name. That one is not allowed.";
  return REASONS[reason] ?? "Something went wrong. Try again.";
}

/** The heading for a failed invite preview: only a dropped connection says "try again"; the other reasons will not change by asking. */
export function friendReasonTitle(reason: string): string {
  return reason === "network" ? "Try again in a moment" : reason === "league_full" ? "This league is full" : reason === "league_not_found" ? "League not found" : reason === "removed_from_league" ? "You cannot join this league" : "This invite is not available";
}

// ---- birthday ---------------------------------------------------------------------------------------------------------
export const BIRTH_YEAR_MIN = 1900;

/** Only the month and year are ever sent. Null when valid. */
export function birthdayError(month: string, year: string, now: Date = new Date()): string | null {
  const m = Number(month);
  const y = Number(year);
  if (!/^\d{1,2}$/.test(month.trim()) || m < 1 || m > 12) return "Enter your birth month as a number from 1 to 12.";
  if (!/^\d{4}$/.test(year.trim()) || y < BIRTH_YEAR_MIN || y > now.getFullYear()) return "Enter your birth year with four digits.";
  return null;
}

export function ageCheckBody(month: string, year: string): { birth_month: number; birth_year: number } {
  return { birth_month: Number(month), birth_year: Number(year) };
}

/** The server asked for the age check again right after it was passed: say so instead of asking in a loop. */
export const AGE_RECHECK_MESSAGE = "We could not confirm your age check. Try again in a moment.";

/**
 * Finishing a lesson goes back to the friend league home that opened it, never stacks a second home on top. Only a lesson reached
 * with no home underneath (a link straight to it) puts the home in its place.
 */
export function lessonFinishAction(routes: ReadonlyArray<{ name: string; params?: { code?: string } | object }>, code: string): "back" | "replace" {
  const wanted = friendNormalizeCode(code);
  const has = routes.slice(0, -1).some((r) => r.name === "FriendLeagueHome" && friendNormalizeCode((r.params as { code?: string } | undefined)?.code ?? "") === wanted);
  return has ? "back" : "replace";
}
