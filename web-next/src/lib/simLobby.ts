// Twin file: web-next/src/lib/simLobby.ts and mobile/src/lib/simLobby.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim friend lobbies (invite and public): the response types of /v1/sim/lobbies* and every word the lobby screens
// show. Pure, no React. Backend: modules/sim/lobby.py. Only what the backend stores is shown here: a lobby has a name, a
// visibility, a week length, a seat count and members with team names. Starting locks the lobby and gives every member their own save of one league; empty seats are AI GMs.
import type { FriendLobbyExtras, FriendOptions, FriendValue } from "./simFriendLeague.ts";
import type { DraftChoiceBody } from "./simLeagueDraft.ts";
import { SHARE_SITE_URL } from "./shareLinks.ts";
import { REAL_CODE_LENGTH, isRealCode } from "./simReal.ts";

export type SimLobbyVisibility = "invite" | "public";

export interface SimLobbyMember {
  team_name: string;
  is_host: boolean;
  is_you: boolean;
  /** Before the start: an opaque id the commissioner's draft order uses. After the start: this person's team. */
  ref?: string;
  team_id?: string | null;
  /** This team's crest slot (1 is the first): decided when the person joined and kept through the lobby, the start and the season, where it is the team id. Absent on an older server. */
  crest_slot?: number | null;
}

export interface SimLobby {
  code: string;
  name: string;
  visibility: SimLobbyVisibility;
  week_hours: number;
  week_label: string;
  season_days: number;
  teams: number;
  seats_filled: number;
  seats_open: number;
  is_host: boolean;
  is_member: boolean;
  members: SimLobbyMember[];
  /** Your own crest slot in this lobby (null when you are not in it): a row that stands for your team draws its colour from it. */
  crest_slot?: number | null;
  created_at?: string | null;
  started: boolean;
  started_at?: string | null;
  /** Seats an AI GM holds when the league starts (or holds now, once started). */
  ai_seats: number;
  /** Not started yet and at least LOBBY_MIN_TO_START members. */
  can_start: boolean;
  /** The caller's own save of the started league; null until they open it. */
  game_id?: string | null;
  /** Friends leagues on the shared engine (server flag on): settings, league id, draft state, changes. See simFriendLeague.ts. */
  settings?: FriendLobbyExtras["settings"];
  shared?: boolean;
  league_id?: string | null;
  result_league_id?: FriendLobbyExtras["result_league_id"];
  league_status?: FriendLobbyExtras["league_status"];
  game_time_utc?: FriendLobbyExtras["game_time_utc"];
  first_game_at?: FriendLobbyExtras["first_game_at"];
  changes?: FriendLobbyExtras["changes"];
  season_weeks?: number;
  left?: boolean;
  rules?: FriendLobbyExtras["rules"];
  open_seats?: FriendLobbyExtras["open_seats"];
  removed?: boolean;
}

export interface SimLobbyUpsell {
  title: string;
  body: string;
}

export interface SimLobbyEnvelope {
  ok: boolean;
  reason: string;
  message?: string;
  fields?: string[];
  is_premium?: boolean;
  upsell?: SimLobbyUpsell | null;
  lobby?: SimLobby;
  lobbies?: SimLobby[];
}

/**
 * The answer a join / start / leave settles on. "Already joined" can come back without the lobby (a stale screen tapped Join):
 * read the lobby once so the person lands in the league they already have a seat in, the same way on the website and the app.
 */
export async function lobbyActionAnswer(res: SimLobbyEnvelope, read: () => Promise<SimLobbyEnvelope>): Promise<SimLobbyEnvelope> {
  if (res.reason === "already_joined" && !res.lobby) return { ...res, lobby: (await read()).lobby ?? undefined };
  return res;
}

export interface SimLobbyOptions extends SimLobbyEnvelope {
  free_season_used: boolean;
  can_create: boolean;
  /** "lobby_limit_reached" when the person already runs the most leagues their plan allows (then `message` says what they can do). Sent only then. */
  why_not?: string;
  week_hours: { hours: number; label: string; season_days: number }[];
  default_week_hours: number;
  team_counts: number[];
  default_teams: number;
  name_max: number;
  team_name_max: number;
  /** Present only while the server's friend-league flag is on. */
  friend_settings?: FriendOptions;
}

export interface SimLobbyCreateBody {
  name: string;
  visibility: SimLobbyVisibility;
  week_hours: number;
  teams: number;
  team_name?: string;
  /** Only the league settings that differ from the defaults (friend leagues). */
  settings?: Record<string, FriendValue>;
  /** The draft choice, in the same call (friend leagues). Without it the league has the automatic draft. */
  draft?: DraftChoiceBody;
  /** The birth month and year, sent once after the server asked for them (``age_needed``). Only the yes/no answer is kept. */
  birth_month?: number;
  birth_year?: number;
}

export const LOBBY_SEASON_WEEKS = 17;
export const LOBBY_CODE_LENGTH = 6;
export const LOBBY_MEMBERS_SHOWN = 6;
export const LOBBY_MIN_TO_START = 2;

export type SimLobbyTab = "all" | "24" | "48" | "72";

export const LOBBY_TABS: { key: SimLobbyTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "24", label: "24h Fast" },
  { key: "48", label: "48h" },
  { key: "72", label: "72h" },
];

/** The `week_hours` query value for a public-list tab (0 means every length). */
export function lobbyTabHours(tab: SimLobbyTab): number {
  return tab === "all" ? 0 : Number(tab);
}

export const LOBBY_WHO: { key: SimLobbyVisibility; label: string }[] = [
  { key: "invite", label: "Invite only" },
  { key: "public", label: "Public lobby" },
];

export function lobbyWhoNote(visibility: SimLobbyVisibility, realKind = false): string {
  return visibility === "invite"
    ? realKind ? "Friends join with the link or the code." : `Friends join with a link or a ${LOBBY_CODE_LENGTH} letter code.`
    : "Anyone can find this league in the public list and take a seat.";
}

export function lobbyWeekOptions(options: SimLobbyOptions | null): { key: string; label: string; pace: string; hours: number; days: number }[] {
  return (options?.week_hours ?? []).map((w) => ({ key: String(w.hours), label: `${w.hours} hours`, pace: w.label, hours: w.hours, days: w.season_days }));
}

export function lobbyWeekNote(hours: number, days: number): string {
  return `${hours}h: a ${LOBBY_SEASON_WEEKS} week season runs about ${days} days.`;
}

export function lobbyWeekChip(hours: number): string {
  return `${hours}h weeks`;
}

export function lobbySeatsLine(lobby: Pick<SimLobby, "seats_open" | "teams"> & { started?: boolean }): string {
  if (lobby.started) return `Started, ${lobby.teams} teams`;
  const n = lobby.seats_open;
  return n <= 0 ? `Full, ${lobby.teams} of ${lobby.teams} seats taken` : `${n} spot${n === 1 ? "" : "s"} left of ${lobby.teams}`;
}

export function lobbySeatsFilled(lobby: Pick<SimLobby, "seats_filled" | "teams">): string {
  return `${lobby.seats_filled} of ${lobby.teams}`;
}

/** Under the seat bar: who holds the seats, "3 people, 9 AI". */
export function lobbySeatsLegend(lobby: Pick<SimLobby, "seats_filled" | "ai_seats">): string {
  return `${lobby.seats_filled} ${lobby.seats_filled === 1 ? "person" : "people"}, ${lobby.ai_seats} AI`;
}

export function lobbyOpenSeatsLine(open: number): string {
  return `${open} open seat${open === 1 ? "" : "s"}`;
}

export function lobbyJoinLink(code: string): string {
  return `${SHARE_SITE_URL}/join/${code}`;
}

export function lobbyShareMessage(lobby: Pick<SimLobby, "name" | "code">): string {
  return `Join my Fantasy Sim league ${lobby.name} on FantasyDesk. Code ${lobby.code}: ${lobbyJoinLink(lobby.code)}`;
}

/** Cleans a typed or pasted code: upper case, letters and digits only, at most six (a real league's code starts with 0 and is longer). */
/** Finding a league to play in: a friend's code first, then the ones anyone can join. The same words on both platforms. */
export const JOIN_LEAGUE_COPY = {
  title: "Join a league",
  codeLabel: "Have a friend's code?",
  find: "Find league",
  open: "Open to everyone",
  signedOut: "Have a league code?",
  signedOutLine: "Type the code a friend sent you. You see the league before you make an account.",
};

export function lobbyNormalizeCode(raw: string): string {
  const clean = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.slice(0, isRealCode(clean) ? REAL_CODE_LENGTH : LOBBY_CODE_LENGTH);
}

export function lobbyCodeReady(raw: string): boolean {
  const clean = lobbyNormalizeCode(raw);
  return clean.length === (isRealCode(clean) ? REAL_CODE_LENGTH : LOBBY_CODE_LENGTH);
}

/** Why Create league is unavailable right now, or null. */
export function lobbyCreateBlock(name: string): string | null {
  return name.trim() ? null : "Name your league to create it.";
}

export function lobbyFreeSeasonLine(options: Pick<SimLobbyOptions, "is_premium" | "free_season_used"> | null): string {
  if (!options) return "";
  if (options.is_premium) return "Pro";
  return options.free_season_used ? "Free season: used" : "Free season: unused";
}

export function lobbyPremiumNote(): string {
  return "Joining is free. You get 1 free sim season to try it, then Pro to keep creating.";
}

/**
 * What the "create" card says, true for the plan the person is on (the server's `can_create`: Pro, or a Free account whose one
 * free sim season is still unused). Only a Free account that has used it is told creating needs Pro and shown the Pro tag and button.
 */
export function lobbyCreateCard(options: Pick<SimLobbyOptions, "is_premium" | "free_season_used" | "can_create" | "why_not" | "message"> | null): {
  title: string;
  note: string;
  line: string | null;
  needsPro: boolean;
} {
  if (options?.why_not === "lobby_limit_reached") {
    return { title: "You run the most leagues your plan allows", note: options.message || lobbyReasonMessage("lobby_limit_reached"), line: null, needsPro: !options.is_premium };
  }
  if (options?.is_premium) return { title: "Create a league", note: "Included with Pro. Joining is free for everyone.", line: null, needsPro: false };
  if (options?.can_create) return { title: "Create a league", note: lobbyPremiumNote(), line: lobbyFreeSeasonLine(options), needsPro: false };
  return { title: "Creating a league needs Pro", note: "Joining is free. Your free sim season is used, so creating another league needs Pro.", line: lobbyFreeSeasonLine(options), needsPro: true };
}

/** The first rows of the member list, and how many are folded behind "Show all". */
export function lobbyMembersShown(members: SimLobbyMember[], expanded: boolean): { shown: SimLobbyMember[]; hidden: number } {
  if (expanded || members.length <= LOBBY_MEMBERS_SHOWN) return { shown: members, hidden: 0 };
  return { shown: members.slice(0, LOBBY_MEMBERS_SHOWN), hidden: members.length - LOBBY_MEMBERS_SHOWN };
}

const REASONS: Record<string, string> = {
  lobby_not_found: "That code does not match a league. Check it and try again.",
  lobby_full: "That league is full.",
  already_joined: "You already have a seat in this league.",
  team_name_taken: "Another team in this league already uses that name. Pick a different one.",
  host_cannot_leave: "You are the commissioner of this league. Delete it instead of leaving.",
  not_host: "Only the commissioner can do that.",
  not_enough_members: `A league needs at least ${LOBBY_MIN_TO_START} teams to start. Share the link to get a friend in.`,
  lobby_started: "This league has already started.",
  lobby_not_started: "The commissioner has not started this league yet.",
  not_member: "You need a seat in this league first.",
  game_limit_reached: "You have the most saved sim games your plan allows. Delete one to open this league.",
  sim_busy: "The simulator is busy. Try again in a moment.",
  lobby_limit_reached: "You already run the most leagues your plan allows. A league stops counting when its season ends. You can also hand the Commissioner role on, or delete a league that has not started.",
  premium_required: "Creating a league needs Pro. Joining is free.",
  sim_storage_unavailable: "Friends leagues are not available yet. Try again later.",
  friend_leagues_unavailable: "Friends leagues are not available right now. Try again later.",
  league_not_found: "We could not find that league.",
  setting_not_available: "That setting is not available in a friend league.",
  teams_below_members: "More people are in than that many teams. Pick a larger number of teams.",
  busy: "Someone changed the league at the same moment. Look at the new settings and try again.",
  seat_taken: "Someone else took that team first. Pick another.",
  no_open_seats: "This league has no open teams.",
  removed_from_league: "You were removed from this league. The commissioner can invite you back.",
};

/** Why the create form is blocked (null when it is not): the server's own words at the hosting limit, else the Pro line. */
export function lobbyCreateWhy(options: Pick<SimLobbyOptions, "can_create" | "why_not" | "message">): string | null {
  if (options.can_create) return null;
  return options.why_not === "lobby_limit_reached" ? options.message || lobbyReasonMessage("lobby_limit_reached") : lobbyReasonMessage("premium_required");
}

export function lobbyReasonMessage(reason: string): string {
  return REASONS[reason] ?? "Something went wrong. Try again.";
}

/** What a lobby page says when its league cannot be opened: the code never matched, or the commissioner deleted it while it was open. */
export type LobbyGone = "never_found" | "deleted";

export function lobbyGoneCopy(gone: LobbyGone): { title: string; subtitle: string } {
  if (gone === "deleted") return { title: "This league was deleted", subtitle: "The commissioner deleted this league, so it is gone for everyone." };
  return { title: "League not found", subtitle: lobbyReasonMessage("lobby_not_found") };
}

export function lobbyStatusChip(lobby: Pick<SimLobby, "started">): string {
  return lobby.started ? "Started" : "Waiting";
}

/** One line under the seat count: what happens at start, or what AI GMs hold now. */
export function lobbyStatusNote(lobby: Pick<SimLobby, "started" | "ai_seats" | "is_host" | "can_start">): string {
  const one = lobby.ai_seats === 1;
  const ai = `${lobby.ai_seats} AI GM${one ? "" : "s"}`;
  if (lobby.started) return lobby.ai_seats > 0 ? `League started. ${ai} ${one ? "holds the empty seat" : "hold the empty seats"}.` : "League started. Every seat has a manager.";
  if (!lobby.is_host) return "Waiting for the commissioner to start. Empty seats are filled by AI GMs.";
  if (!lobby.can_start) return `Starting needs ${LOBBY_MIN_TO_START} teams. Share the link to get a friend in.`;
  return lobby.ai_seats > 0 ? `Starting locks the lobby. ${ai} ${one ? "fills the empty seat" : "fill the empty seats"}.` : "Starting locks the lobby.";
}

export const LOBBY_START_LABEL = "Start the league";
/** Under the Start button: what happens to the seats nobody took. */
export const LOBBY_AI_FILL_NOTE = "AI teams fill any open spots";
export const LOBBY_OPEN_LABEL = "Open draft";

/**
 * Whether the week-length filter row is worth showing. Hidden when the whole public list is empty (nothing to filter); a narrowed
 * tab keeps the row so the person can always go back to All, and it stays through a reload of the list.
 */
export function showLobbyTabs(tab: SimLobbyTab, lobbies: readonly unknown[] | null): boolean {
  return tab !== "all" || (lobbies !== null && lobbies.length > 0);
}

export function lobbyEmptyCopy(tab: SimLobbyTab): { title: string; subtitle: string } {
  return tab === "all"
    ? { title: "No public leagues yet", subtitle: "Start one and others can take a seat." }
    : { title: "No leagues at this pace", subtitle: "Try All, or start one." };
}
