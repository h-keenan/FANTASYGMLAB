/**
 * News is one destination with two tabs (NFL / My League; 2026-11-16 nav consolidation). League Recaps became the My League
 * tab, so every old League Recaps link (push deep links, the roundup alert card, the retired /league-recaps route) is built
 * here. News is account-wide, so the league rides along as `?league=` (the shell keeps the league context from it).
 */
export type NewsTab = "nfl" | "league";

export function parseNewsTab(value: string | null | undefined): NewsTab {
  return value === "league" ? "league" : "nfl";
}

/** The tab News opens on: an explicit `?tab=` wins, else My League inside a league and NFL outside one (coridian_, 2026-12-24). */
export function resolveNewsTab(param: string | null | undefined, leagueId: string | null | undefined): NewsTab {
  if (param === "league" || param === "nfl") return param;
  return leagueId ? "league" : "nfl";
}

/**
 * Every link into News is built here so the league can never be dropped (clicking News used to leave the league and hide its
 * news). With a league the URL always names its tab (NFL included), so the NFL tab still carries `league`/`name`.
 */
export function newsHref(opts: {
  leagueId?: string | null;
  leagueName?: string | null;
  tab?: NewsTab;
  playerId?: string;
  playerName?: string;
  recaps?: string;
  week?: number;
} = {}): string {
  const query = new URLSearchParams();
  const tab = opts.tab ?? (opts.leagueId ? "league" : "nfl");
  if (opts.leagueId || tab === "league") query.set("tab", tab);
  if (opts.leagueId) query.set("league", opts.leagueId);
  if (opts.leagueId && opts.leagueName) query.set("name", opts.leagueName);
  if (opts.playerId) {
    query.set("player", opts.playerId);
    // `name` is the league's name once a league rides along, so the player's name moves to `playerName`.
    query.set(opts.leagueId ? "playerName" : "name", opts.playerName ?? "");
  }
  if (opts.recaps && opts.recaps !== "recaps") query.set("recaps", opts.recaps);
  if (opts.week) query.set("week", String(opts.week));
  const text = query.toString()
  return text ? `/news?${text}` : "/news";
}

export function leagueRecapsHref(leagueId: string, leagueName: string, opts: { recaps?: string; week?: number } = {}): string {
  return newsHref({ leagueId, leagueName, tab: "league", ...opts });
}

/** Route params for opening News in the app: the league in context always rides along, whichever tab opens. */
export function newsRouteParams(
  league: { leagueId: string; leagueName: string } | null | undefined,
  tab?: NewsTab,
): { initialTab: NewsTab; leagueId?: string; leagueName?: string } {
  return { initialTab: resolveNewsTab(tab, league?.leagueId), ...(league ? { leagueId: league.leagueId, leagueName: league.leagueName } : {}) };
}
