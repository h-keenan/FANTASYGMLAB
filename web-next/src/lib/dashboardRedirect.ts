import { leagueHomePath } from "@/lib/leaguePlatform";

export interface SavedLeagueRef {
  league_id: string;
  league_name: string | null;
  /** The league the user marked as default. Honored before any other fallback, same as the app. */
  is_default?: boolean | null;
}

/**
 * Where a bare /dashboard (no league id) goes: signed out -> the landing page; no saved league -> the connect-league
 * flow; one league -> its home; several -> the last-opened league when still saved, else the saved default, else the first by league id (stable).
 */
/** The league to open when none is named: the last opened (when still saved), else the saved default, else the first by id (stable). */
export function pickLeague<T extends SavedLeagueRef>(leagues: readonly T[], lastLeagueId: string | null): T | null {
  if (leagues.length === 0) return null;
  return (
    leagues.find((l) => l.league_id === lastLeagueId) ??
    leagues.find((l) => l.is_default) ??
    [...leagues].sort((x, y) => x.league_id.localeCompare(y.league_id))[0]
  );
}

export function dashboardRedirectTarget(
  signedIn: boolean,
  leagues: readonly SavedLeagueRef[],
  lastLeagueId: string | null,
): string {
  if (!signedIn) return "/";
  if (leagues.length === 0) return "/connect-league";
  const pick =
    leagues.find((l) => l.league_id === lastLeagueId) ??
    leagues.find((l) => l.is_default) ??
    [...leagues].sort((x, y) => x.league_id.localeCompare(y.league_id))[0];
  return leagueHomePath(pick.league_id, pick.league_name || pick.league_id);
}
