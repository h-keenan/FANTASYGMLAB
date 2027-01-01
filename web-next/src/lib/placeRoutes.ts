import type { BottomTab } from "@/lib/bottomNav";
import { tradesHomeSegment } from "@/lib/leaguePlatform";
import { placeBarActive, placeBarTabs, placeKey, placeHome, placeOfSocial, samePlace, socialPlaceParams, type BarOptions, type Place, type SimLeagueSection, type SimPage } from "@/lib/headerPlace";
import { HOME_PATH } from "@/lib/retiredRoutes";
import type { SocialTab } from "@/lib/simSocial";

/**
 * Web: the route <-> Place translation (the shared model is lib/headerPlace.ts). A place is read from the path (and `?league=`), and a
 * place is turned back into a page: its remembered one, or its home. Pure.
 */

type Search = { get(key: string): string | null };

const SIM_LEAGUE_SECTIONS: readonly SimLeagueSection[] = ["lineup", "players", "trades", "league", "chat", "commissioner"];
/** Real-league pages carry the league id as their second path segment. News and the account-wide pages carry it as `?league=`. */
const LEAGUE_SEGMENTS = new Set([
  "dashboard", "alerts", "my-team", "matchup", "players", "waivers", "gm-plan", "season-forecast", "gm-targets", "team-situation", "draft-center", "live-draft",
  "player-compare", "college-scouting", "trade-hub", "trade-finder", "trade-analyzer", "trade-offer", "trade-history", "league-rankings", "league-recaps", "games", "commissioner",
]);

const parts = (pathname: string | null | undefined) => (pathname || "").split("?")[0]!.split("#")[0]!.split("/").filter(Boolean);

function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** The place a route is in. `leagueId` is the router's league param when it has one; otherwise the id is read from the path itself or `?league=`. */
export function placeForRoute(pathname: string | null | undefined, search: Search, leagueId?: string | null): Place {
  const segs = parts(pathname);
  const root = segs[0] ?? "";
  if (root === "gm-game") return search.get("game") ? { kind: "solo", gameId: search.get("game") as string } : { kind: "simHome", page: "home" };
  if (root === "friends") return placeOfSocial({ leagueId: search.get("league"), leagueName: search.get("name"), sim: search.get("sim") }) ?? { kind: "all" };
  if (root === "sim-daily") return { kind: "simHome", page: "daily" };
  if (root === "sim-gauntlet") return { kind: "simHome", page: "gauntlet" };
  if (root === "sim-lobby") return { kind: "simHome", page: "leagues" };
  if (root === "sim-leagues") {
    const id = segs[1];
    if (!id || id === "leaderboard" || id === "profile") return { kind: "simHome", page: "leagues" };
    const section = SIM_LEAGUE_SECTIONS.find((s) => s === segs[2]) ?? "home";
    return { kind: "simLeague", id: decode(id), section };
  }
  const id = leagueId || (LEAGUE_SEGMENTS.has(root) && segs[1] ? decode(segs[1]) : null) || search.get("league");
  if (id) return { kind: "league", leagueId: id, leagueName: search.get("name") || "" };
  return { kind: "all" };
}

const SIM_PAGE_PATH: Record<SimPage, string> = { home: "/gm-game", leagues: "/sim-leagues", friends: "/friends", daily: "/sim-daily/leaderboard", gauntlet: "/sim-gauntlet" };

/** The address of a Social tab that keeps `place` (the page it was opened from): `/friends?tab=chats&league=ID&name=X`. */
export function socialHref(tab: SocialTab, place: Place | null): string {
  const { leagueId, leagueName, sim } = socialPlaceParams(place);
  const q = new URLSearchParams();
  if (tab !== "friends") q.set("tab", tab);
  if (leagueId) q.set("league", leagueId);
  if (leagueName) q.set("name", leagueName);
  if (sim) q.set("sim", sim);
  const text = q.toString();
  return text ? `/friends?${text}` : "/friends";
}

/** The page a place opens on its own: its home. */
export function homePathFor(place: Place): string {
  switch (place.kind) {
    case "all":
      return HOME_PATH;
    case "league":
      return `/dashboard/${encodeURIComponent(place.leagueId)}?name=${encodeURIComponent(place.leagueName || place.leagueId)}`;
    case "simHome":
      return SIM_PAGE_PATH.home;
    case "simLeague":
      return `/sim-leagues/${encodeURIComponent(place.id)}`;
    case "solo":
      return `/gm-game?game=${encodeURIComponent(place.gameId)}`;
  }
}

/** Whether a remembered page (path and query) still belongs to the place it was remembered for. */
export function rememberedPageApplies(place: Place, page: string): boolean {
  const [path, query = ""] = page.split("?");
  const q = new URLSearchParams(query);
  const there = placeForRoute(path, q);
  if (!samePlace(there, place)) return false;
  if ((path ?? "").startsWith("/friends")) return false; // Social only passes through a place: switching back goes to the place itself
  // A league's pages need the league's name carried; a page for the wrong platform (ESPN has no trade hub) is dropped.
  if (place.kind === "league") return !(path ?? "").startsWith("/trade-hub/") || tradesHomeSegment(place.leagueId) === "trade-hub";
  return true;
}

/** Where switching to a place lands: the page last seen there when it still applies, else its home. A real league's name is kept on the address. */
export function landingPath(place: Place, remembered: string | null): string {
  if (remembered && rememberedPageApplies(place, remembered)) {
    if (place.kind === "league" && !/[?&]name=/.test(remembered)) return `${remembered}${remembered.includes("?") ? "&" : "?"}name=${encodeURIComponent(place.leagueName || place.leagueId)}`;
    return remembered;
  }
  return homePathFor(placeHome(place));
}

// ---------------------------------------------------------------------------------------------------------------------- the bottom bar

const SIM_LEAGUE_TAB_SECTION: Record<string, SimLeagueSection> = { home: "home", team: "lineup", players: "players", trades: "trades" };

/** The href of one bar tab of a place; More has none (it opens the navigation sheet). */
export function barTabHref(place: Place, key: string): string | undefined {
  if (key === "more") return undefined;
  switch (place.kind) {
    case "all":
      return key === "news" ? "/news" : key === "moves" ? "/moves" : HOME_PATH;
    case "simHome":
      return key === "leagues" ? SIM_PAGE_PATH.leagues : SIM_PAGE_PATH.home;
    case "simLeague": {
      const section = SIM_LEAGUE_TAB_SECTION[key] ?? "home";
      return `/sim-leagues/${encodeURIComponent(place.id)}${section === "home" ? "" : `/${section}`}`;
    }
    default:
      return undefined;
  }
}

/** The bar for a Sim place or "all": the shared tabs plus each tab's route. (A real league's bar comes from shellNav.shellTabs.) */
export function placeTabs(place: Place, opts: BarOptions = {}): BottomTab[] {
  return placeBarTabs(place, opts).map((t) => ({ ...t, href: barTabHref(place, t.key) }));
}

// ----------------------------------------------------------------------------------------------------------------------- the side menu

/** The route of one item of a Sim place's side-menu group (lib/headerPlace.ts placeMenuGroup). */
export function menuItemHref(place: Place, key: string): string {
  if (place.kind === "simLeague") {
    const base = `/sim-leagues/${encodeURIComponent(place.id)}`;
    if (key === "sim") return SIM_PAGE_PATH.home;
    if (key === "home") return base;
    return `${base}/${key === "team" ? "lineup" : key}`;
  }
  return SIM_PAGE_PATH[key as SimPage] ?? SIM_PAGE_PATH.home;
}

export { placeBarActive, placeKey };
