/**
 * Shared "not ready yet" classification for the GET endpoints that return a
 * `reason` instead of data (services/mobile_api_service.py's
 * `_resolve_my_roster` and friends: no linked Sleeper username, that
 * username isn't a member of the league, or the roster resolved but is
 * empty). My Team, Trade Hub, and now Waivers each hit the exact same three
 * `reason` values — this was a byte-identical `NO_LEAGUE_REASONS` Set plus a
 * near-identical if/elif ladder duplicated three times
 * (myTeamPresentation.ts, tradeHubPresentation.ts, and this page's own
 * waiversPresentation.ts). Consolidated here (Revision 4 CSS/redundancy
 * cleanup pass) so only the page-specific copy for each reason still lives
 * at each call site.
 */
/** The server's reason when Sleeper itself answered that the league does not exist (never a timeout or an outage). */
export const LEAGUE_DELETED_REASON = "league_deleted";
export const LEAGUE_DELETED_MESSAGE = "Sleeper says this league no longer exists.";

const LEAGUE_LINK_REASONS = new Set([
  "no_sleeper_username_linked",
  "sleeper_user_not_found",
  "not_a_member_of_league",
]);

/**
 * `platform` is the imported platform's name ("ESPN", "Yahoo", "MFL", "Fleaflicker") for an imported league, "" for Sleeper
 * (lib/leaguePlatform.ts importedPlatformLabel). Imported leagues have no Sleeper link to fix, so their sentences say what
 * to do on that platform's terms; a failed league read (`league_not_found`) is said as a read that can be tried again,
 * never as an empty roster.
 */
export function notReadyReasonMessage(
  reason: string,
  copy: { linkAccount: string; emptyRoster?: string },
  platform: string = "",
): string | null {
  if (reason === LEAGUE_DELETED_REASON) return LEAGUE_DELETED_MESSAGE;
  if (reason === "league_not_found") {
    return `We couldn't read this ${platform ? `${platform} ` : ""}league just now. Try again.`;
  }
  if (platform && (reason === "not_a_member_of_league" || reason === "espn_team_not_selected")) {
    return `We can't tell which team is yours in this ${platform} league. Add the league again from Add a league and pick your team.`;
  }
  // ESPN leagues (modules/espn_leagues.py) know "my roster" from the team
  // picked at import, not a Sleeper link.
  if (reason === "espn_team_not_selected") {
    return "We don't know which team is yours in this league. Add it again from Add a league and pick your team.";
  }
  if (LEAGUE_LINK_REASONS.has(reason)) return copy.linkAccount;
  if (reason === "empty_roster" && copy.emptyRoster) return copy.emptyRoster;
  if (reason === "no_player_data") {
    return "Player data isn't available right now. Try again in a bit.";
  }
  return null;
}

/**
 * The Today page's line for an empty roster. Only a league before or during its draft can say the draft may still be running;
 * a league in season or finished (`league_status` from the Dashboard answer) just says the team has no players.
 */
export function todayEmptyRosterCopy(leagueStatus?: string | null): string {
  if (leagueStatus === "in_season") return "Your team has no players right now. Add some from the waiver wire.";
  if (leagueStatus === "complete") return "This league is over and your team has no players.";
  return "Your roster doesn't have any players yet. This is expected if your draft is still in progress.";
}
