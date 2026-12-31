/**
 * Which platform a saved league comes from, and which pages it can open.
 *
 * ESPN leagues are saved under the id "espn:{espnLeagueId}:{season}"
 * (modules/espn_leagues.py on the API side), so the id itself carries the
 * platform marker. They can feed only the pages listed in
 * ESPN_SUPPORTED_SEGMENTS; every other league-scoped page shows
 * "Not available for ESPN leagues" (EspnUnavailableState) instead of
 * loading, and the API refuses those routes for ESPN ids too.
 */

import { nflSeason } from "./seasonYear";

export const ESPN_NOT_AVAILABLE_MESSAGE = "Not available for ESPN leagues.";

/**
 * Fleaflicker ("fleaflicker:{id}:{season}") and MFL ("mfl:{id}:{season}")
 * leagues (modules/fleaflicker_leagues.py, modules/mfl_leagues.py) follow the
 * exact ESPN pattern: same saved-league column, same Sleeper-shaped data, same
 * supported pages. So `isEspnLeagueId` (kept under its old name for its many
 * callers) is true for every imported, non-Sleeper league.
 */
const IMPORTED_PLATFORM_LABELS: Record<string, string> = { espn: "ESPN", fleaflicker: "Fleaflicker", mfl: "MFL", yahoo: "Yahoo" };

/** "ESPN" | "Fleaflicker" | "MFL" | "Yahoo" for an imported league id, "" for Sleeper. */
export function importedPlatformLabel(leagueId: string | null | undefined): string {
  if (typeof leagueId !== "string") return "";
  const prefix = leagueId.split(":", 1)[0];
  return leagueId.includes(":") ? (IMPORTED_PLATFORM_LABELS[prefix] ?? "") : "";
}

/**
 * The one place a screen asks "which platform is this league on". Wording ("place the claim in Sleeper") and links
 * ("Open in Sleeper") come only from here, so an imported league never shows Sleeper's name or a dead sleeper.com link.
 */
export function leaguePlatformName(leagueId: string | null | undefined): string {
  return importedPlatformLabel(leagueId) || "Sleeper";
}

/** Where to open this league on its own platform, or null when we have no link (every imported league). */
export function leaguePlatformUrl(leagueId: string | null | undefined): string | null {
  if (!leagueId || importedPlatformLabel(leagueId)) return null;
  return `https://sleeper.com/leagues/${encodeURIComponent(leagueId)}`;
}

export function isEspnLeagueId(leagueId: string | null | undefined): boolean {
  return importedPlatformLabel(leagueId) !== "";
}

/** Whether the league's weekly recap (News, My League tab) exists: imported leagues have none, so nothing may link to it. */
export function leagueRecapAvailable(leagueId: string | null | undefined): boolean {
  return !isEspnLeagueId(leagueId);
}

/** Whether the league has a news feed matched to its rosters (alerts, News "your players"): imported leagues have none, and the API refuses the read, so nobody asks and nothing offers a retry that cannot work. */
export function rosterNewsAvailable(leagueId: string | null | undefined): boolean {
  return Boolean(leagueId) && !isEspnLeagueId(leagueId);
}

/** "Not available for MFL leagues." for the league's own platform. */
export function notAvailableMessage(leagueId: string | null | undefined): string {
  return `Not available for ${importedPlatformLabel(leagueId) || "ESPN"} leagues.`;
}

/**
 * What an imported league (ESPN, Yahoo, MFL, Fleaflicker) can serve: the league-scoped API routes, the part after
 * /v1/leagues/{id}. The ONE statement the server gate, the web pages and the app screens all follow. It mirrors
 * modules/espn_leagues.py ESPN_SUPPORTED_LEAGUE_ROUTES; tests/test_imported_league_support_parity.py fails when the two,
 * the web page table below or the app's screen table disagree.
 */
export const IMPORTED_LEAGUE_ROUTES: readonly string[] = [
  "",
  "/users",
  "/rosters",
  "/team-profiles",
  "/team-rankings",
  "/my-roster",
  "/my-team",
  "/my-team-needs",
  "/rankings",
  "/trade-analyzer",
  "/dashboard",
  "/matchup",
  "/matchup/what-if",
  "/draft-picks",
  "/players/search",
  "/save",
  "/archive",
  "/restore",
];
const IMPORTED_PLAYER_RANK_ROUTE = /^\/players\/[^/]+\/rank$/;

/** Whether the league's own platform can answer this league-scoped route. Sleeper leagues answer every route. Callers skip a read that is `false` instead of asking and getting a 409. */
export function leagueServes(leagueId: string | null | undefined, route: string): boolean {
  if (!isEspnLeagueId(leagueId)) return true;
  const clean = route.length > 1 ? route.replace(/\/+$/, "") : route;
  return IMPORTED_LEAGUE_ROUTES.includes(clean) || IMPORTED_PLAYER_RANK_ROUTE.test(clean);
}

/** The league route each league-scoped page (first path segment, league id second) needs to open. */
export const LEAGUE_PAGE_ROUTE: Readonly<Record<string, string>> = {
  dashboard: "/dashboard",
  alerts: "/alerts",
  "my-team": "/my-team",
  matchup: "/matchup",
  waivers: "/waivers",
  players: "/rankings",
  "player-compare": "/rankings",
  "league-rankings": "/team-rankings",
  "trade-hub": "/trade-hub",
  "trade-finder": "/trade-finder",
  "trade-offer": "/trade-target",
  "trade-analyzer": "/trade-analyzer",
  "gm-plan": "/gm-plan",
  "gm-targets": "/gm-targets",
  "team-situation": "/team-stance",
  "draft-center": "/draft-center",
  "fantasy-sim": "/games/season-sim",
  "live-draft": "/live-draft",
  "league-recaps": "/recap",
  commissioner: "/commissioner/integrity",
  "guess-the-player-leaderboard": "/guess-the-player/leaderboard",
};

/** First path segment of every league-scoped page an imported league can open: the pages whose route it serves. */
export const ESPN_SUPPORTED_SEGMENTS: ReadonlySet<string> = new Set(
  Object.entries(LEAGUE_PAGE_ROUTE)
    .filter(([, route]) => IMPORTED_LEAGUE_ROUTES.includes(route))
    .map(([segment]) => segment),
);

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The ESPN league id when `pathname` is a page ESPN leagues can't open yet, else null. */
export function espnUnavailableLeagueId(pathname: string | null | undefined): string | null {
  if (!pathname) return null;
  const [, segment = "", rawLeagueId = ""] = pathname.split("/");
  if (!(segment in LEAGUE_PAGE_ROUTE) || ESPN_SUPPORTED_SEGMENTS.has(segment)) return null;
  const leagueId = safeDecode(rawLeagueId);
  return isEspnLeagueId(leagueId) ? leagueId : null;
}

/** Whether `/<segment>/<leagueId>` opens for this league, rather than the "Not available" page. For links that offer a page. */
export function leaguePageAvailable(segment: string, leagueId: string): boolean {
  return espnUnavailableLeagueId(`/${segment}/${encodeURIComponent(leagueId)}`) === null;
}

/** `href` itself when it opens for the league it names, null when it is a league page an imported league cannot open (or no href). One gate for every league link built as a string. */
export function availableLeagueHref(href: string | null | undefined): string | null {
  if (!href) return null;
  return espnUnavailableLeagueId(href.split(/[?#]/, 1)[0]) === null ? href : null;
}

/** The first Trades page a league can open: Ideas, or Grade a trade for an imported league (as the app's footer does). */
export function tradesHomeSegment(leagueId: string): "trade-hub" | "trade-analyzer" {
  return leaguePageAvailable("trade-hub", leagueId) ? "trade-hub" : "trade-analyzer";
}

/** Where opening a league lands: the Dashboard, for every platform (imported
 * leagues show what their data supports; see docs/platform-import-status.md). */
export function leagueHomePath(leagueId: string, leagueName: string): string {
  return `/dashboard/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`;
}

/** The season an imported league is read for by default: the NFL season in effect (it flips at kickoff, not on January 1),
 * the same rule the server's season clock uses. */
export function importDefaultSeason(now: Date = new Date()): number {
  return nflSeason(now);
}

/** Seasons offered in the import's season picker, newest first. The next season is offered too once the new calendar year
 * has started (platforms roll leagues over in the offseason), but never as the default. */
export function espnSeasonOptions(now: Date = new Date()): number[] {
  const season = importDefaultSeason(now);
  const options = [season, season - 1, season - 2];
  return now.getFullYear() > season ? [season + 1, ...options] : options;
}

/** ESPN setting a league manager changes to make a private league readable. */
export const ESPN_PRIVATE_LEAGUE_HINT =
  "This league is private. Ask your league manager to turn on League Settings > Make League Viewable to Public in ESPN, then retry.";

/** Inline help when an ESPN league is private and no login can be stored here. Uses only the existing private-league options (public toggle, or the espn_s2/SWID login panel); no new auth. */
export const ESPN_PRIVATE_HELP_STEPS: readonly string[] = [
  "Easiest: ask your league manager to open League Settings in ESPN and turn on Make League Viewable to Public.",
  "Then come back here and tap Try again.",
  "Or connect your ESPN login (two cookies from your own signed-in ESPN session). Sign in to FantasyDesk first, then enter the league ID again and we'll walk you through it.",
  "Don't want to wait? Try a sample league now and connect this one later.",
];

/** Privacy-safe analytics `result` for a failed ESPN import preview. */
export function espnImportFailureResult(reason: string | null | undefined): "espn_private" | "espn_not_found" | "espn_error" {
  if (reason === "private_league") return "espn_private";
  if (reason === "league_not_found") return "espn_not_found";
  return "espn_error";
}

/** The ESPN login panel's heading: the first connect, or a saved login ESPN refused for this league (expired, or an
 * account that is not in it). */
export const ESPN_LOGIN_ASK = "This league is private. Connect your ESPN login to read it.";
export const ESPN_LOGIN_REFUSED_ASK = "ESPN didn't accept your saved login. Paste fresh values from the account that's in this league.";
export const ESPN_LOGIN_REFUSED = "ESPN didn't accept your saved login.";

/** Why ESPN private leagues need a login, shown above the espn_s2 / SWID fields. */
export const ESPN_LOGIN_WHY =
  "ESPN doesn't let other apps read a private league. Two cookies from your own signed-in ESPN session (espn_s2 and SWID) do. They are stored encrypted, used only to read your ESPN leagues, and never shown back. Remove them anytime.";

/** Step-by-step for finding the two cookies in a desktop browser. */
export const ESPN_COOKIE_STEPS: readonly string[] = [
  "On a computer, sign in to ESPN Fantasy in your browser.",
  "Open Developer Tools (F12, or right-click > Inspect).",
  "Go to the Application tab (Chrome/Edge) or Storage tab (Firefox/Safari).",
  "Open Cookies > espn.com (or fantasy.espn.com).",
  "Copy the Value of espn_s2 (a very long string) and of SWID (looks like {XXXXXXXX-XXXX-...}, braces included).",
  "Paste both below.",
];

/** Message for a failed credentials save/delete; the server's own message wins. */
export function espnCredentialFailureMessage(result: { reason?: string; message?: string } | null | undefined): string {
  if (result?.message) return result.message;
  if (result?.reason === "not_configured") return "Connecting private ESPN leagues isn't available right now.";
  return "Couldn't save your ESPN login. Check both values and try again.";
}
