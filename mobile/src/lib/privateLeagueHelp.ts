/**
 * What a private-league failure says first. Pure and import-free; byte-identical twin of mobile/src/lib/privateLeagueHelp.ts.
 *
 * A private ESPN, Fleaflicker or MFL league cannot be read without steps that are hard on a phone (a commissioner setting, or
 * two cookies from a computer). So the first thing offered is what works on a phone right away: a sample league, or Sleeper.
 * The technical steps stay, one tap below (a collapsed disclosure). Screens use the existing ErrorCard / Button.
 */
export const PRIVATE_LEAGUE_TITLE = "This league is private";
export const PRIVATE_LEAGUE_BODY = "Private leagues take extra steps that are hard on a phone. These work right away.";
export const PRIVATE_LEAGUE_USE_SLEEPER = "Use Sleeper instead";
export const PRIVATE_LEAGUE_STEPS_LABEL = "Steps to connect this league";
export const PRIVATE_LEAGUE_TRY_AGAIN = "Try again";

/** Which failed lookups get the private-league card: ESPN, Fleaflicker and MFL answer `private_league`; Yahoo has no such failure. */
export function isPrivateLeagueFailure(platform: string, reason: string | null | undefined): boolean {
  return reason === "private_league" && (platform === "espn" || platform === "fleaflicker" || platform === "mfl");
}
