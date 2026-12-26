// Twin file: web-next/src/lib/simLobby.ts and mobile/src/lib/simLobby.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim friend lobbies (invite and public): the response types of /v1/sim/lobbies* and every word the lobby screens
// show. Pure, no React. Backend: modules/sim/lobby.py. Only what the backend stores is shown here: a lobby has a name, a
// visibility, a week length, a seat count and members with team names. Starting the league is not built yet.
import { SHARE_SITE_URL } from "./shareLinks.ts";

export type SimLobbyVisibility = "invite" | "public";

export interface SimLobbyMember {
  team_name: string;
  is_host: boolean;
  is_you: boolean;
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
  created_at?: string | null;
}

export interface SimLobbyUpsell {
  title: string;
  body: string;
}

export interface SimLobbyEnvelope {
  ok: boolean;
  reason: string;
  is_premium?: boolean;
  upsell?: SimLobbyUpsell | null;
  lobby?: SimLobby;
  lobbies?: SimLobby[];
}

export interface SimLobbyOptions extends SimLobbyEnvelope {
  free_season_used: boolean;
  can_create: boolean;
  week_hours: { hours: number; label: string; season_days: number }[];
  default_week_hours: number;
  team_counts: number[];
  default_teams: number;
  name_max: number;
  team_name_max: number;
}

export interface SimLobbyCreateBody {
  name: string;
  visibility: SimLobbyVisibility;
  week_hours: number;
  teams: number;
  team_name?: string;
}

export const LOBBY_SEASON_WEEKS = 17;
export const LOBBY_CODE_LENGTH = 6;
export const LOBBY_MEMBERS_SHOWN = 6;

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

export function lobbyWhoNote(visibility: SimLobbyVisibility): string {
  return visibility === "invite"
    ? `Friends join with a link or a ${LOBBY_CODE_LENGTH} letter code.`
    : "Anyone can find this league in the public list and take a seat.";
}

export function lobbyWeekOptions(options: SimLobbyOptions | null): { key: string; label: string; hours: number; days: number }[] {
  return (options?.week_hours ?? []).map((w) => ({ key: String(w.hours), label: `${w.hours}h ${w.label}`, hours: w.hours, days: w.season_days }));
}

export function lobbyWeekNote(hours: number, days: number): string {
  return `${hours}h: a ${LOBBY_SEASON_WEEKS} week season runs about ${days} days.`;
}

export function lobbyWeekChip(hours: number): string {
  return `${hours}h weeks`;
}

export function lobbySeatsLine(lobby: Pick<SimLobby, "seats_open" | "teams">): string {
  const n = lobby.seats_open;
  return n <= 0 ? `Full, ${lobby.teams} of ${lobby.teams} seats taken` : `${n} spot${n === 1 ? "" : "s"} left of ${lobby.teams}`;
}

export function lobbySeatsFilled(lobby: Pick<SimLobby, "seats_filled" | "teams">): string {
  return `${lobby.seats_filled} of ${lobby.teams}`;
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

/** Cleans a typed or pasted code: upper case, letters and digits only, at most six. */
export function lobbyNormalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, LOBBY_CODE_LENGTH);
}

export function lobbyCodeReady(raw: string): boolean {
  return lobbyNormalizeCode(raw).length === LOBBY_CODE_LENGTH;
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

/** The first rows of the member list, and how many are folded behind "Show all". */
export function lobbyMembersShown(members: SimLobbyMember[], expanded: boolean): { shown: SimLobbyMember[]; hidden: number } {
  if (expanded || members.length <= LOBBY_MEMBERS_SHOWN) return { shown: members, hidden: 0 };
  return { shown: members.slice(0, LOBBY_MEMBERS_SHOWN), hidden: members.length - LOBBY_MEMBERS_SHOWN };
}

const REASONS: Record<string, string> = {
  lobby_not_found: "That code does not match a league. Check it and try again.",
  lobby_full: "That league is full.",
  already_joined: "You already have a seat in this league.",
  host_cannot_leave: "You host this league. Delete it instead of leaving.",
  not_host: "Only the host can delete a league.",
  lobby_limit_reached: "You already host the most leagues your plan allows. Delete one to create another.",
  premium_required: "Creating a league needs Pro. Joining is free.",
  sim_storage_unavailable: "Friend leagues are not available yet. Try again later.",
};

export function lobbyReasonMessage(reason: string): string {
  return REASONS[reason] ?? "Something went wrong. Try again.";
}

export function lobbyEmptyCopy(tab: SimLobbyTab): { title: string; subtitle: string } {
  return tab === "all"
    ? { title: "No public leagues yet", subtitle: "Start one and others can take a seat." }
    : { title: "No leagues at this pace", subtitle: "Try All, or start one." };
}
