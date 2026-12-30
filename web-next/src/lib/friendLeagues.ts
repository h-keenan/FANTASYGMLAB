// Twin file: web-next/src/lib/friendLeagues.ts and mobile/src/lib/friendLeagues.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Friends leagues (the beginner path): response types of /v1/sim/friend-leagues*, /v1/sim/age-check and /v1/sim/learn-progress,
// every word the screens show, the reason-to-sentence mapping and the countdown maths. Pure, no React. Backend:
// modules/sim/game_api.py add_friend_routes and modules/sim/friends.py. Today a league is a group plus a made up practice
// season for each person; real scores need a licensed source, so real games are a 2027 promise and the copy says so.
import { SHARE_DOMAIN, SHARE_SITE_URL } from "./shareLinks.ts";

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

export interface FriendCreateBody {
  name: string;
  team_name?: string;
  teams: number;
  rules: FriendRules;
  sport: "football";
  fav_team?: string;
  display_name?: string;
}

export interface FriendReportBody {
  target_kind: "league_name" | "team_name" | "member";
  reason: "rude" | "harassment" | "spam" | "other";
  seat?: number;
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

/** The options answer as the screens use it: only a clean `ok` answer is "ready"; everything else (unavailable, an error, nothing) shows nothing new. */
export function optionsReady(res: (FriendEnvelope & Partial<FriendOptions>) | null | undefined): res is FriendOptions {
  return Boolean(res) && !friendsUnavailable(res) && res!.ok === true;
}

/** The leagues to list for "my friends leagues": none unless the server answered cleanly. */
export function myLeaguesFrom(res: FriendEnvelope | null | undefined): FriendLeague[] {
  return res && !friendsUnavailable(res) && res.ok ? (res.leagues ?? []) : [];
}

export const FRIEND_CODE_LENGTH = 6;
export const FRIEND_NAME_MAX = 30;

/** Friends to invite (the person making the league is the extra team): 7, 9, 11, 13 make 8, 10, 12, 14 teams. */
export const FRIEND_INVITE_SIZES: readonly number[] = [7, 9, 11, 13];
export const FRIEND_DEFAULT_INVITES = 7;

export function teamsForFriends(friends: number): number {
  return friends + 1;
}

export function friendsForTeams(teams: number): number {
  return teams - 1;
}

export function sizeNote(friends: number): string {
  const teams = teamsForFriends(friends);
  return `That makes ${teams === 8 ? "an" : "a"} ${teams} team league with you. Any empty spot is played by a computer team until a friend joins.`;
}

export const PRACTICE_NOTE_TITLE = "Practice first, real games in 2027.";
export const PRACTICE_NOTE_BODY =
  "Practice scores are made up. Each friend plays their own copy of the practice season. Your group and league stay the same when real games start in September 2027.";
export const NO_MONEY_NOTE = "No money, no prizes and no chat. Just the game.";

export const MODE_TITLE = "How do you want to play?";
export const MODE_BODY = "You can always change this later.";
export const MODE_LEAGUE = {
  title: "Start a league with friends",
  body: "You are the commissioner, which just means you set it up. Friends join with a link.",
  cta: "Get started",
};
export const MODE_JOIN = { title: "Join with a code", body: "A friend sent you a 6 letter code" };
export const MODE_PRACTICE = { title: "Practice on my own", body: "A made up season, just you" };
export const MODE_HAVE_LEAGUE = { label: "I already have a league (Sleeper, ESPN, Yahoo...)", note: "Optional. You can connect one any time in Settings." };
export const JOIN_FIND_LABEL = "Find league";

export const CREATE_TITLE = "Name your league";
export const CREATE_BODY = "Your friends see this name when they join.";
export const CREATE_NAME_LABEL = "League name";
export const CREATE_NAME_HINT = `Up to ${FRIEND_NAME_MAX} characters. Names are checked for rude words.`;
export const CREATE_SIZE_LABEL = "How many friends do you want to invite?";
export const CREATE_RULES_LABEL = "Rules";
export const CREATE_CTA = "Create league";
export const RULES_CHOICES: readonly { key: FriendRules; title: string; body: string; badge?: string; live: boolean }[] = [
  { key: "simple", title: "Simple", body: "Fewest rules to learn. You score points for yards and touchdowns, and each team starts nine players a week.", badge: "Recommended", live: true },
  { key: "custom", title: "Custom", body: "Pick the scoring yourself. Coming later.", live: false },
];

export const INVITE_TITLE = "Invite your friends";
export const INVITE_BODY = "Send this link. Anyone with it can join until your league is full.";
export const INVITE_WHO_LABEL = "Who has joined";
export const INVITE_SHARE_LABEL = "Share invite link";
export const INVITE_COPY_LABEL = "Copy invite link";
export const INVITE_COPIED_LABEL = "Link copied";
export const INVITE_HOME_LABEL = "Go to my league";

export const HOME_PRACTICE = { section: "Practice the draft", title: "Draft a team, no pressure", kicker: "Try it before the real one", body: "Takes about 5 minutes. Scores are made up.", cta: "Practice the draft", again: "Open my practice" };
export const HOME_FRIENDS_LABEL = "Your friends";
export const HOME_INVITE_MORE = "Invite more";
export const HOME_LEARN_LABEL = "Learn";

export const JOIN_TEAM_LABEL = "Name your team";
export const JOIN_AGE_NOTE = "You must be 13 or older. We ask your birthday next.";
export const JOIN_SIGN_IN = "I already have an account. Sign in";

export const BIRTHDAY_TITLE = "One quick check";
export const BIRTHDAY_BODY = "You must be 13 or older. Tell us your birth month and year. We use them once to check your age and never keep them.";
export const BIRTHDAY_CTA = "Continue";

export function friendJoinLink(code: string): string {
  return `${SHARE_SITE_URL}/join/${code}`;
}

export function friendJoinLinkDisplay(code: string): string {
  return `${SHARE_DOMAIN}/join/${code}`;
}

export function friendShareMessage(league: Pick<FriendLeague, "name" | "code">): string {
  return `Join my fantasy football league ${league.name} on FantasyDesk. Code ${league.code}: ${friendJoinLink(league.code)}`;
}

export function friendNormalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, FRIEND_CODE_LENGTH);
}

export function friendCodeReady(raw: string): boolean {
  return friendNormalizeCode(raw).length === FRIEND_CODE_LENGTH;
}

/** The code of a join link, from `https://fantasydesk.app/join/K7M2QX`, `fantasygmlab://join/K7M2QX` or a bare path. Null when it is not one. */
export function joinCodeFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const match = /(?:^|\/)join\/([A-Za-z0-9]{6})(?:[/?#]|$)/.exec(url);
  return match ? friendNormalizeCode(match[1]) : null;
}

/** App deep link that opens the make-a-league screen (the how to play card leaves onboarding through it). Web is the path /friends/new. */
export const FRIEND_CREATE_APP_URL = "fantasygmlab://friends/new";

export function isFriendCreateUrl(url: string | null | undefined): boolean {
  return Boolean(url) && /^[a-z][a-z0-9+.-]*:\/\/\/?friends\/new\/?(?:[?#].*)?$/i.test((url ?? "").trim());
}

export function nameBlock(name: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "Name your league to create it.";
  if (trimmed.length > FRIEND_NAME_MAX) return `Use ${FRIEND_NAME_MAX} characters or fewer.`;
  return null;
}

export function seatsLine(league: Pick<FriendLeague, "seats_filled" | "teams">): string {
  return `${league.seats_filled} of ${league.teams}`;
}

export const MY_LEAGUES_LABEL = "Friends leagues";

/** One line under a league in a list: "Commissioner, 3 of 8 teams" or "3 of 8 teams". */
export function leagueRowLine(league: Pick<FriendLeague, "seats_filled" | "teams" | "is_commissioner">): string {
  const teams = `${league.seats_filled} of ${league.teams} teams`;
  return league.is_commissioner ? `Commissioner, ${teams}` : teams;
}

export function openSpotsLine(open: number): string {
  return `${open} open spot${open === 1 ? "" : "s"}`;
}

export function computerTeamsLine(): string {
  return "Computer teams play them for now";
}

/** "3 of 8 spots filled. Maya and Dan have joined." (names are team names of the other members). */
export function whoJoinedLine(league: Pick<FriendLeague, "seats_filled" | "teams" | "members">): string {
  const others = league.members.filter((m) => !m.is_you).map((m) => m.team_name);
  const head = `${league.seats_filled} of ${league.teams} spots filled.`;
  if (others.length === 0) return `${head} Nobody else has joined yet.`;
  const list = others.length === 1 ? others[0] : `${others.slice(0, -1).join(", ")} and ${others[others.length - 1]}`;
  return `${head} ${list} ${others.length === 1 ? "has" : "have"} joined.`;
}

export function memberSubtitle(member: FriendMember): string {
  if (member.blocked) return "You blocked this person";
  if (member.is_you) return member.is_commissioner ? "You, commissioner" : "You";
  if (member.is_commissioner) return "Commissioner";
  return member.practice_done ? "Finished the practice draft" : "In the league";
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
  lobby_limit_reached: "You already run the most leagues your plan allows. Close one to make another.",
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

/** Reasons that mean "show the upgrade card" (the existing upsell pattern), not an error line. */
export function isUpsellReason(reason: string): boolean {
  return reason === "premium_required" || reason === "lobby_limit_reached";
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

// ---- countdown --------------------------------------------------------------------------------------------------------
/** The practice window runs from December 2026 to draft month. August 2027 is the draft; real games start in September 2027. */
const WINDOW_START = Date.UTC(2026, 11, 1);
const DRAFT_START = Date.UTC(2027, 7, 1);
const DRAFT_END = Date.UTC(2027, 8, 1);

export interface DraftCountdown {
  value: string;
  unit: string;
  title: string;
  /** 0 to 1: how far through the wait it is. */
  progress: number;
  a11y: string;
}

export function draftCountdown(now: Date = new Date()): DraftCountdown {
  const t = now.getTime();
  const progress = Math.min(1, Math.max(0, (t - WINDOW_START) / (DRAFT_START - WINDOW_START)));
  if (t >= DRAFT_END) return { value: "Now", unit: "live", title: "Real games have started", progress: 1, a11y: "Real games have started" };
  if (t >= DRAFT_START) return { value: "Aug", unit: "this month", title: "Draft day is this month", progress: 1, a11y: "Draft day is this month" };
  const months = (2027 - now.getUTCFullYear()) * 12 + (7 - now.getUTCMonth());
  if (months <= 1) {
    const days = Math.max(1, Math.ceil((DRAFT_START - t) / 86_400_000));
    return { value: String(days), unit: days === 1 ? "day" : "days", title: "Draft day is in August", progress, a11y: `${days} ${days === 1 ? "day" : "days"} until the draft` };
  }
  return { value: String(months), unit: "months", title: "Draft day is in August", progress, a11y: `${months} months until the draft` };
}

export const COUNTDOWN_BODY = "The draft is when everyone picks their players. Real games start in September 2027.";

// ---- manage menu ------------------------------------------------------------------------------------------------------
export const MANAGE_TITLE = "League options";
export const REPORT_REASONS: readonly { key: FriendReportBody["reason"]; label: string }[] = [
  { key: "rude", label: "Rude or offensive" },
  { key: "harassment", label: "Harassment" },
  { key: "spam", label: "Spam" },
  { key: "other", label: "Something else" },
];

export const LEAVE_COPY = { label: "Leave league", prompt: "Leave this league?", confirm: "Leave", error: "Could not leave the league." };
export const CLOSE_COPY = { label: "Close league", prompt: "Close this league for everyone? Practice games people made stay theirs.", confirm: "Close league", error: "Could not close the league." };
export const REMOVE_COPY = { label: "Remove from league", prompt: "Remove this person? They cannot rejoin.", confirm: "Remove", error: "Could not remove this person." };
export const UNBLOCK_COPY = { label: "Unblock", error: "Could not unblock this person." };
export const BLOCK_COPY = { label: "Block", prompt: "Block this person? You will not see their team name.", confirm: "Block", error: "Could not block this person." };
export const REPORT_COPY = { label: "Report", prompt: "Why are you reporting this?", sent: "Thanks. We will take a look.", error: "Could not send the report." };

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
