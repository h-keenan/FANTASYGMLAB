// Twin file: web-next/src/lib/headerPlace.ts and mobile/src/lib/headerPlace.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// WHERE YOU ARE, as one small value the header button, the bottom bar, the side menu and the switcher all read. The product owner's
// decision: "the main way of navigation between real leagues and fantasy Sim and the different sports will be in the header". Pure: no
// React, no DOM, no router. Each platform turns a route into a Place (web by path, the app by route name) and turns a Place back into a
// page; everything between is here, so the two cannot drift.
import type { BottomTab } from "./bottomNav.ts";

/** The pages of the Fantasy Sim home: what the header's second line and the bar's lit tab say. */
export type SimPage = "home" | "leagues" | "friends" | "daily" | "gauntlet";
/** The sections of one shared Sim league that have a page of their own. */
export type SimLeagueSection = "home" | "lineup" | "players" | "trades" | "league" | "chat" | "commissioner";

export type Place =
  /** "All your leagues": the overview of every real league. */
  | { kind: "all" }
  | { kind: "league"; leagueId: string; leagueName: string }
  | { kind: "simHome"; page: SimPage }
  | { kind: "simLeague"; id: string; section: SimLeagueSection }
  /** A solo game. It draws its own header, bar and orb; it is a place only so it can be listed, checked and remembered. */
  | { kind: "solo"; gameId: string };

export const ALL_LEAGUES_TITLE = "All your leagues";
export const YOUR_LEAGUES_TITLE = "Your leagues";
export const SIM_TITLE = "Fantasy Sim";
export const SIM_HOME_TITLE = "Fantasy Sim home";

/** One key per place, ignoring the page you are on in it: "all", "league:ID", "sim", "sim:ID", "solo:ID". */
export function placeKey(place: Place): string {
  switch (place.kind) {
    case "all":
      return "all";
    case "league":
      return `league:${place.leagueId}`;
    case "simHome":
      return "sim";
    case "simLeague":
      return `sim:${place.id}`;
    case "solo":
      return `solo:${place.gameId}`;
  }
}

export function samePlace(a: Place | null | undefined, b: Place | null | undefined): boolean {
  return Boolean(a && b) && placeKey(a as Place) === placeKey(b as Place);
}

/**
 * Social (friends, chats, community) belongs to no place: it opens from the header of every page and keeps the place you came from, carried
 * as params (web: in the address; the app: route params). `sim` is "home" for the Fantasy Sim home and its pages, else a shared league's id.
 */
export function socialPlaceParams(place: Place | null | undefined): Record<string, string> {
  switch (place?.kind) {
    case "league":
      return { leagueId: place.leagueId, leagueName: place.leagueName };
    case "simHome":
    case "solo":
      return { sim: "home" };
    case "simLeague":
      return { sim: place.id };
    default:
      return {};
  }
}

/** The place Social was opened from, or null when nothing was carried. */
export function placeOfSocial(p: { leagueId?: string | null; leagueName?: string | null; sim?: string | null }): Place | null {
  if (p.leagueId) return { kind: "league", leagueId: p.leagueId, leagueName: p.leagueName || "" };
  if (p.sim === "home") return { kind: "simHome", page: "friends" };
  if (p.sim) return { kind: "simLeague", id: p.sim, section: "home" };
  return null;
}

/** The home of a place: where switching to it lands when nothing is remembered for it. */
export function placeHome(place: Place): Place {
  switch (place.kind) {
    case "simHome":
      return { kind: "simHome", page: "home" };
    case "simLeague":
      return { kind: "simLeague", id: place.id, section: "home" };
    default:
      return place;
  }
}

// ----------------------------------------------------------------------------------------------------------------- the header button

/** The three products the header can name. The key is also the topic (lib/topicColors.ts) that colours the tile and the product name. */
export type ProductKey = "football" | "basketball" | "sim";

export const PRODUCT_LABEL: Record<ProductKey, string> = { football: "Football", basketball: "Basketball", sim: SIM_TITLE };

export interface PlaceButtonInfo {
  /** The real league's value view ("Dynasty"), when known. */
  lensLabel?: string | null;
  teams?: number | null;
  /** The saved league's sport ("football", "basketball"); missing is football. */
  sport?: string | null;
  /** A shared Sim league's name and kind, when the Sim reads have answered. */
  simName?: string | null;
  simKind?: "friends" | "ranked" | "real" | null;
  /** Your team in that league (its name and team id): the header crest is your team's, the same as on every other page. */
  simCrest?: { name: string; seat: string | number | null } | null;
}

export interface PlaceButtonModel {
  title: string;
  /** Which product tile the button draws: football or basketball for FantasyDesk places, the controller for every Fantasy Sim place. */
  product: ProductKey;
  /** The product's name, drawn first in its colour on the short line; null when the title already is the product (Sim home, solo game). */
  productLabel: string | null;
  /** What follows the product name ("Dynasty, 12 teams", "Friends"), or null. */
  detail: string | null;
  /** The whole short line as plain text ("Football · Dynasty"), or null for none. */
  line: string | null;
  /** What the crest is drawn from; the menu rows still draw it (PlaceCrest). */
  crest: { kind: "league" | "sim" | "all" | "simHome"; seed: string; seat?: string | number | null };
  ariaLabel: string;
}

const SIM_PAGE_LINE: Record<SimPage, string> = { home: "Home", leagues: "Leagues", friends: "Social", daily: "Daily Season", gauntlet: "The Gauntlet" };
const LINE_SEPARATOR = " \u00b7 ";

/** The product a place belongs to: every Fantasy Sim place is the Sim; a real league is its sport (football unless it says basketball). */
export function productOf(place: Place, sport?: string | null): ProductKey {
  if (place.kind === "simHome" || place.kind === "simLeague" || place.kind === "solo") return "sim";
  return place.kind === "league" && sport === "basketball" ? "basketball" : "football";
}

/** The one header button: product tile, name, and a short line under it that names the product first ("Football · Dynasty"). */
export function placeButton(place: Place, info: PlaceButtonInfo = {}): PlaceButtonModel {
  const product = productOf(place, info.sport);
  let title: string;
  let productLabel: string | null = PRODUCT_LABEL[product];
  let detail: string | null;
  let crest: PlaceButtonModel["crest"];
  switch (place.kind) {
    case "all":
      title = YOUR_LEAGUES_TITLE;
      detail = null;
      crest = { kind: "all", seed: "all" };
      break;
    case "league":
      title = place.leagueName;
      detail = [info.lensLabel || null, info.teams ? `${info.teams} teams` : null].filter(Boolean).join(", ") || null;
      crest = { kind: "league", seed: place.leagueId };
      break;
    case "simHome":
      title = SIM_TITLE;
      productLabel = null;
      detail = SIM_PAGE_LINE[place.page];
      crest = { kind: "simHome", seed: "sim" };
      break;
    case "simLeague":
      title = info.simName || "Sim league";
      detail = info.simKind === "real" ? "Real NFL league" : info.simKind === "friends" ? "Friends" : info.simKind === "ranked" ? "Ranked" : null;
      crest = info.simCrest ? { kind: "sim", seed: info.simCrest.name, seat: info.simCrest.seat } : { kind: "sim", seed: info.simName || place.id };
      break;
    case "solo":
      title = SIM_TITLE;
      productLabel = null;
      detail = "Solo game";
      crest = { kind: "simHome", seed: "sim" };
      break;
  }
  const ariaDetail = place.kind === "simLeague" && info.simKind !== "real" && detail ? detail.toLowerCase() : detail;
  const line = [productLabel, detail].filter(Boolean).join(LINE_SEPARATOR) || null;
  const spoken = [title, productLabel, ariaDetail].filter(Boolean).join(", ");
  return { title, product, productLabel, detail, line, crest, ariaLabel: `${spoken}. Switch league or game` };
}

// --------------------------------------------------------------------------------------------------------------------- the bottom bar

/** Reserved for options a bar may one day take (the people icon in the header owns Social, so the bar needs none today). */
export type BarOptions = Record<string, never>;

/**
 * The bottom bar for a place. A real league keeps Today, Team, Trades, League, More. "All your leagues" is Leagues, Moves, News, More (Moves and News light their own tab on their own page; inside a league they stay in More).
 * The Sim home and its pages are Home, Leagues, More (Social is the people icon in the header). Inside a shared Sim league the bar is that
 * league's own sections with the names the solo game uses: Home, Team (your lineup), Players, Trades. Chat and the commissioner have
 * no tab: a tab must never lead nowhere, and those pages are reached from the league's home. The solo game draws its own bar.
 * Inside a league, Moves and News are in More.
 */
export function placeBarTabs(place: Place, _opts: BarOptions = {}): BottomTab[] {
  switch (place.kind) {
    case "league":
      return [
        { key: "today", label: "Today", glyph: "home" },
        { key: "team", label: "Team", glyph: "team" },
        { key: "trades", label: "Trades", glyph: "trades" },
        { key: "league", label: "League", glyph: "league" },
        { key: "more", label: "More", glyph: "more" },
      ];
    case "all":
      return [
        { key: "home", label: "Leagues", glyph: "leagues" },
        { key: "moves", label: "Moves", glyph: "moves" },
        { key: "news", label: "News", glyph: "news" },
        { key: "more", label: "More", glyph: "more" },
      ];
    case "simHome":
      return [
        { key: "home", label: "Home", glyph: "home" },
        { key: "leagues", label: "Leagues", glyph: "leagues" },
        { key: "more", label: "More", glyph: "more" },
      ];
    case "simLeague":
      return [
        { key: "home", label: "Home", glyph: "home" },
        { key: "team", label: "Team", glyph: "team" },
        { key: "players", label: "Players", glyph: "players" },
        { key: "trades", label: "Trades", glyph: "trades" },
        { key: "more", label: "More", glyph: "more" },
      ];
    case "solo":
      return [];
  }
}

/** The lit bar tab for a place. A page that is not one of the tabs lights its closest one, else More. `leagueTab` is the page's own tab key where the route says it: a league's tab, or "moves" / "news" outside a league. */
export function placeBarActive(place: Place, leagueTab?: string): string {
  switch (place.kind) {
    case "league":
      return leagueTab ?? "more";
    case "all":
      return leagueTab === "moves" || leagueTab === "news" ? leagueTab : "home";
    case "simHome":
      return place.page === "leagues" ? "leagues" : "home";
    case "simLeague":
      return place.section === "lineup" ? "team" : place.section === "players" ? "players" : place.section === "trades" ? "trades" : "home";
    case "solo":
      return "";
  }
}

// -------------------------------------------------------------------------------------------------------------------- the side menu

export interface PlaceMenuItem {
  key: string;
  label: string;
}

/**
 * Which switchable Sim pages the server has on, as far as it has answered. A page that is off, still unknown or failed to answer is `false`:
 * its row is not listed, so nothing is drawn and then taken away (the same rule the Fantasy Sim home's tiles follow, lib/simHomePage.ts).
 * `chat` is this one league's chat (each league answers for itself).
 */
export interface SimSwitches {
  daily: boolean;
  gauntlet: boolean;
  chat: boolean;
}

/** Nothing switched on: what a menu draws before the server has answered. */
export const SIM_SWITCHES_NONE: SimSwitches = { daily: false, gauntlet: false, chat: false };

export interface MenuOptions {
  sim?: SimSwitches;
}

/**
 * The extra menu group a Sim place adds on top of the always-present General and Account groups. The desktop side menu and the phone
 * "Where to go" sheet (web and app) both list exactly this group, so they cannot differ. Real-league places add nothing here (their
 * groups are the league's own destinations). Every item is a page the site already has; a row for a page that is switched off is left out.
 * A solo game is listed like the Sim home (it draws its own bar, but the menu must still be the Sim's).
 */
export function placeMenuGroup(place: Place, opts: MenuOptions = {}): { label: string; items: PlaceMenuItem[] } | null {
  const sim = opts.sim ?? SIM_SWITCHES_NONE;
  if (place.kind === "simHome" || place.kind === "solo") {
    return {
      label: SIM_TITLE,
      items: [
        { key: "home", label: SIM_HOME_TITLE },
        { key: "leagues", label: "Leagues" },
        ...(sim.daily ? [{ key: "daily", label: "Daily Season" }] : []),
        ...(sim.gauntlet ? [{ key: "gauntlet", label: "The Gauntlet" }] : []),
      ],
    };
  }
  if (place.kind === "simLeague") {
    return {
      label: SIM_TITLE,
      items: [
        { key: "sim", label: SIM_HOME_TITLE },
        { key: "home", label: "League home" },
        { key: "team", label: "Team" },
        { key: "players", label: "Players" },
        { key: "trades", label: "Trades" },
        { key: "league", label: "League standings" },
        ...(sim.chat ? [{ key: "chat", label: "Chat" }] : []),
      ],
    };
  }
  return null;
}

// ----------------------------------------------------------------------------------------------------------------- last page in a place

export type PlaceMemory = Record<string, string>;
export const PLACE_MEMORY_MAX = 40;

/** Remember the page you are on in a place (a path on the web, a route on the app, as text). A place with no page of its own is not stored. */
export function rememberPlacePage(memory: PlaceMemory, place: Place, page: string | null | undefined): PlaceMemory {
  if (!page || place.kind === "solo") return memory;
  const key = placeKey(place);
  if (memory[key] === page) return memory;
  const next: PlaceMemory = { ...memory };
  delete next[key];
  next[key] = page; // most recent last
  const keys = Object.keys(next);
  for (const old of keys.slice(0, Math.max(0, keys.length - PLACE_MEMORY_MAX))) delete next[old];
  return next;
}

/**
 * Where switching to a place lands: the page last seen there, when `applies` still accepts it (the page may be gone, or belong to
 * something that changed); otherwise null, and the caller opens the place's home.
 */
export function pageToRestore(memory: PlaceMemory, place: Place, applies: (page: string) => boolean): string | null {
  const page = memory[placeKey(place)];
  return page && applies(page) ? page : null;
}
