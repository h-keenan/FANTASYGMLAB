// Twin file: web-next/src/lib/portfolioUnreadable.ts and mobile/src/lib/portfolioUnreadable.ts carry the same code (scripts/check_lib_twins.mjs).
//
// Portfolio and Exposure copy and rules shared by both platforms, pure (no React, no network):
//  - the "your saved leagues could not be read" state, keyed on the server's reason, so a failed read is never told as "No saved leagues yet";
//  - the note about imported leagues (named by their own platform, never a hardcoded "ESPN");
//  - how many Exposure rows to draw at a time.

import { importedPlatformLabel } from './leaguePlatform.ts';

/** The reason the server sends (HTTP 200, empty lists) when it could not read the account's saved leagues. */
export const SAVED_LEAGUES_UNAVAILABLE = "saved_leagues_unavailable";

export function savedLeaguesUnavailable(response: { reason?: string | null } | null | undefined): boolean {
  return response?.reason === SAVED_LEAGUES_UNAVAILABLE;
}

export const SAVED_LEAGUES_UNAVAILABLE_COPY = {
  title: "Couldn't load your leagues",
  message: "Your saved leagues could not be read just now. Nothing was removed. Try again in a moment.",
} as const;

/** Thrown by a read whose answer says the saved leagues could not be read, so the read counts as failed (stale data stays, a retry is offered). */
export class SavedLeaguesUnreadableError extends Error {
  constructor() {
    super(SAVED_LEAGUES_UNAVAILABLE_COPY.message);
    this.name = "SavedLeaguesUnreadableError";
  }
}

/** Returns the response, or throws SavedLeaguesUnreadableError when it carries the unavailable reason. */
export function requireReadableSavedLeagues<T extends { reason?: string | null }>(response: T): T {
  if (savedLeaguesUnavailable(response)) throw new SavedLeaguesUnreadableError();
  return response;
}

/** Distinct platform names of imported league ids, in order of first appearance ("ESPN", "MFL"). */
export function importedPlatformNames(leagueIds: ReadonlyArray<string | null | undefined>): string[] {
  const names: string[] = [];
  for (const id of leagueIds) {
    const name = importedPlatformLabel(id);
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "Imported";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** "Portfolio isn't available for MFL leagues. Open them from My Team instead." for the leagues' own platforms. */
export function importedLeaguesNote(leagueIds: ReadonlyArray<string | null | undefined>): string {
  return `Portfolio isn't available for ${joinNames(importedPlatformNames(leagueIds))} leagues. Open them from My Team instead.`;
}

/** "Not included: A, B (ESPN leagues aren't supported yet)" for Exposure's skipped leagues. */
export function exposureSkippedNote(
  skipped: ReadonlyArray<{ league_id?: string | null; league_name: string; reason?: string | null }>,
): string {
  const names = skipped.map((league) => league.league_name).join(", ");
  const imported = importedPlatformNames(skipped.filter((league) => league.reason === "espn_not_supported").map((league) => league.league_id));
  const tail = skipped.some((league) => league.reason === "espn_not_supported")
    ? ` (${joinNames(imported)} leagues aren't supported yet)`
    : "";
  return `Not included: ${names}${tail}`;
}

/** Exposure rows drawn at a time on the web (the app uses ProgressiveRows). */
export const EXPOSURE_PAGE_SIZE = 60;

/** How many rows to draw after `pages` taps of Show more. */
export function exposureVisibleCount(total: number, pages: number): number {
  return Math.min(Math.max(0, total), EXPOSURE_PAGE_SIZE * (Math.max(0, pages) + 1));
}

/** Stable React key for one league line under a player (two leagues can share a name). */
export function exposureLeagueKey(league: { league_id?: string | null }, index: number): string {
  return league.league_id ? `id:${league.league_id}` : `i:${index}`;
}
