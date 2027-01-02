// Twin file: web-next/src/lib/headerMenu.ts and mobile/src/lib/headerMenu.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// THE header menu, pure: the one menu the header button opens. Two sides, picked by a switch at the top: FantasyDesk (your leagues, that
// league's pages, the pages across your leagues, Getting started, the value view) and Fantasy Sim (Play, your Sim leagues, that Sim league's
// pages). The foot (Account, Pro) is the same on both. The lists of pages, their short grid labels and their order live here once, so the
// phone sheet, the computer popover and the app sheet cannot drift apart; a page's full name and its Pro flag come from lib/navCatalog.ts,
// the same catalog the More sheet and the side menu read. The leagues themselves come from lib/placeSwitcher.ts (buildSwitcher).
import { HEADER_SPORTS } from "./headerContext.model.ts";
import { PRODUCT_LABEL, type Place, type ProductKey, type SimSwitches } from "./headerPlace.ts";
import { navPage } from "./navCatalog.ts";
import { buildSwitcher, type SwitcherInput, type SwitcherRow } from "./placeSwitcher.ts";

export type MenuSide = "desk" | "sim";

/** The two sides of the menu, one per product family: FantasyDesk (real leagues) and Fantasy Sim. Kept as the menu's one-choice-of-two. */
export const MENU_SIDES: readonly { key: MenuSide; label: string }[] = [
  { key: "desk", label: "FantasyDesk" },
  { key: "sim", label: "Fantasy Sim" },
];

export interface ProductCard {
  /** "football" (or another registered sport) for the desk side, "sim" for Fantasy Sim. */
  key: string;
  side: MenuSide;
  product: ProductKey;
  name: string;
  /** The one short line under the name. */
  line: string;
}

/** The line under the Fantasy Sim card: Daily is named only when the server has it on (the same switch playItems reads). */
export function simCardLine(sim: Pick<SimSwitches, "daily">): string {
  return sim.daily ? "Friends, solo, daily" : "Friends and solo";
}

/**
 * The product cards at the top of the menu: one per sport that has data (the registry in headerContext.model.ts: football only today),
 * then Fantasy Sim. Two cards today. A card is one choice of the group (radio semantics on both platforms).
 */
export function productCards(sim: Pick<SimSwitches, "daily">): ProductCard[] {
  const sports = HEADER_SPORTS.filter((s) => s.hasData).map<ProductCard>((s) => ({
    key: s.id,
    side: "desk",
    product: s.id === "basketball" ? "basketball" : "football",
    name: s.label,
    line: "Your real leagues",
  }));
  return [...sports, { key: "sim", side: "sim", product: "sim", name: PRODUCT_LABEL.sim, line: simCardLine(sim) }];
}

/** The side you are in opens first: any Fantasy Sim place is the Sim side, everything else is FantasyDesk. */
export function menuSideOf(place: Place): MenuSide {
  return place.kind === "simHome" || place.kind === "simLeague" || place.kind === "solo" ? "sim" : "desk";
}

export const MENU_COPY = {
  title: "Menu",
  yourLeagues: "Your leagues",
  addLeague: "Add a league",
  trySample: "Try the sample league",
  acrossLeagues: "Across your leagues",
  gettingStarted: "Getting started",
  valueView: "Value view",
  play: "Play",
  yourSimLeagues: "Your Sim leagues",
  createOrJoin: "Start or join a league",
  search: "Search players and pages",
  searchGame: "Search players in this game",
  simEmpty: "No Sim leagues yet",
  simEmptyLine: "Start one with your friends, or join with a code.",
  account: "Account",
  seePro: "See Pro",
  pro: "Pro",
  founder: "Founder Analytics",
  desksFailed: "Your leagues didn't load.",
  simFailed: "Your Fantasy Sim leagues didn't load.",
  tryAgain: "Try again",
} as const;

/** "In Sample League": the heading over the grid of one league's pages. */
export const menuInHeading = (leagueName: string): string => `In ${leagueName}`;
/** The row that opens the rest of a long list of leagues. */
export const menuShowAll = (count: number): string => `Show all ${count} leagues`;

/** Most leagues listed before "Show all": the current one and the next four. */
export const MENU_LEAGUES_SHOWN = 5;

// ------------------------------------------------------------------------------------------------------------------------ the page grids

export interface MenuCell {
  key: string;
  /** The short name under the icon. */
  label: string;
  /** The full name, for a screen reader. */
  name: string;
  /** Paid page: the grid draws the gold Pro marker to someone on Free. */
  pro: boolean;
}

const cell = (key: string, label: string, name: string, pro = false): MenuCell => ({ key, label, name, pro });
const fromCatalog = (key: string, label: string): MenuCell => {
  const page = navPage(key);
  return cell(key, label, page.label, page.pro === true);
};

/** One real league's pages, in the order of the approved drawing. The keys are navCatalog page keys. */
export function leagueCells(): MenuCell[] {
  return [
    fromCatalog("dashboard", "Today"),
    fromCatalog("my-team", "Team"),
    fromCatalog("matchup", "Matchup"),
    fromCatalog("waivers", "Waivers"),
    fromCatalog("trade-hub", "Trades"),
    fromCatalog("players", "Players"),
    fromCatalog("league-rankings", "Rankings"),
    fromCatalog("draft-center", "Draft"),
    fromCatalog("gm-plan", "GM Plan"),
    fromCatalog("games", "Games"),
    fromCatalog("commissioner", "Commish"),
  ];
}

/** The pages that are about every league: keys "moves", "news", "nfl-games", "standing", "community", and on the app "your-players". */
export function acrossCells(platform: "web" | "app"): MenuCell[] {
  return [
    cell("moves", "Moves", "Moves"),
    fromCatalog("news", "News"),
    cell("nfl-games", "NFL games", "NFL games"),
    // Standing is the Pro tab of the Your leagues page (lib/navDestinations.ts), so it wears the Pro marker too.
    cell("standing", "Standing", "Standing across your leagues", true),
    fromCatalog("community", "Social"),
    ...(platform === "app" ? [cell("your-players", "Your players", "Your players")] : []),
  ];
}

/** Getting started: the two pages the More sheet lists, and the sample league. */
export function startCells(): MenuCell[] {
  return [cell("features", "Features", "Features"), cell("guide", "League guide", "First league guide"), cell("sample", "Sample league", "Try the sample league")];
}

export interface PlayItem {
  /** "home", "daily" or "gauntlet": the keys of lib/headerPlace.ts placeMenuGroup. */
  key: "home" | "daily" | "gauntlet";
  label: string;
  line: string;
}

/** The Play group. Daily Season and The Gauntlet are there only when the server has them on; anything off, unknown or failed is not drawn. */
export function playItems(sim: SimSwitches): PlayItem[] {
  return [
    { key: "home", label: "Fantasy Sim home", line: "Daily, friends and solo" },
    ...(sim.daily ? [{ key: "daily" as const, label: "Daily Season", line: "Today's one-try season" }] : []),
    ...(sim.gauntlet ? [{ key: "gauntlet" as const, label: "The Gauntlet", line: "The season-long knockout" }] : []),
  ];
}

/** One shared Sim league's pages. Keys are lib/headerPlace.ts placeMenuGroup keys; Chat only where that league has it on. */
export function simLeagueCells(sim: SimSwitches): MenuCell[] {
  return [
    cell("home", "Home", "League home"),
    cell("team", "Team", "Team"),
    cell("players", "Players", "Players"),
    cell("trades", "Trades", "Trades"),
    cell("league", "Standings", "League standings"),
    ...(sim.chat ? [cell("chat", "Chat", "Chat")] : []),
  ];
}

// ---------------------------------------------------------------------------------------------------------------------------- the leagues

/**
 * Which league rows to draw. Up to five, all of them; more than five, the current one and the next four, the rest behind "Show all N leagues"
 * (so the pages below stay near). Searching or opening the rest shows every match.
 */
export function windowLeagues<T extends { current: boolean }>(rows: readonly T[], opts: { expanded: boolean; searching: boolean }): { shown: T[]; hidden: number } {
  if (opts.expanded || opts.searching || rows.length <= MENU_LEAGUES_SHOWN) return { shown: [...rows], hidden: 0 };
  const current = rows.filter((r) => r.current);
  const others = rows.filter((r) => !r.current);
  const shown = [...current, ...others].slice(0, MENU_LEAGUES_SHOWN);
  return { shown, hidden: rows.length - shown.length };
}

export interface DeskMenu {
  /** Every real league that matches, in order. */
  leagues: SwitcherRow[];
  shown: SwitcherRow[];
  /** How many leagues "Show all" would add. */
  hidden: number;
  /** "All your leagues". */
  all: SwitcherRow;
  showSearch: boolean;
  noMatch: boolean;
  leagueCount: number;
  sports: ReturnType<typeof buildSwitcher>["sports"];
}

export function buildDeskMenu(input: SwitcherInput & { expanded?: boolean }): DeskMenu {
  const m = buildSwitcher(input);
  const all = m.real.find((r) => r.place.kind === "all") as SwitcherRow;
  const leagues = m.real.filter((r) => r.place.kind === "league");
  const { shown, hidden } = windowLeagues(leagues, { expanded: input.expanded === true, searching: input.query.trim() !== "" });
  return { leagues, shown, hidden, all, showSearch: m.showSearch, noMatch: m.noMatch, leagueCount: m.leagueCount, sports: m.sports };
}

export interface SimMenu {
  /** The Fantasy Sim home row (its crest, its check when you are on the Sim home). */
  home: SwitcherRow | null;
  /** Shared Sim leagues and unfinished solo games. */
  rows: SwitcherRow[];
  failed: boolean;
}

export function buildSimMenu(input: SwitcherInput): SimMenu {
  const m = buildSwitcher({ ...input, query: "" });
  return { home: m.sim.find((r) => r.place.kind === "simHome") ?? null, rows: m.sim.filter((r) => r.place.kind === "simLeague" || r.place.kind === "solo"), failed: m.simFailed };
}

/** The Sim league the page grid is for: only inside a shared Sim league (a solo game has its own bar). */
export function simGridLeague(place: Place): string | null {
  return place.kind === "simLeague" ? place.id : null;
}

/** The foot's right side: "See Pro" for Free, "Pro" (manage) for Pro, nothing while the plan is unknown. */
export function footProLabel(isPro: boolean | null): string | null {
  return isPro === null ? null : isPro ? MENU_COPY.pro : MENU_COPY.seePro;
}
