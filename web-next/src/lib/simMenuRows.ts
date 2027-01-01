import type { NavDestination } from "@/lib/navDestinations";
import type { Place, PlaceMenuItem } from "@/lib/headerPlace";
import { menuItemHref } from "@/lib/placeRoutes";

/** The Sim group's icons: the same ones a real league uses for the same page. */
export const SIM_MENU_GLYPH: Record<string, NavDestination["glyph"]> = { leagues: "leagueRankings", gauntlet: "leagueRankings", daily: "matchup", team: "myTeam", players: "players", trades: "tradeHub", league: "leagueRankings", chat: "news" };

const SIM_MENU_SUBTITLE: Record<string, string> = {
  sim: "Your games and leagues",
  home: "",
  leagues: "Friends and ranked leagues",
  daily: "Today's one-try season",
  gauntlet: "The season-long knockout",
  team: "Your lineup",
  players: "Free agents and your roster",
  trades: "Offers and ideas",
  league: "Standings, scores and the feed",
  chat: "Talk to your league",
};

/** One row per item of a Sim place's menu group (lib/headerPlace.ts placeMenuGroup), for the side menu and the phone sheet alike. */
export function simMenuDestinations(place: Place, items: readonly PlaceMenuItem[], home = "Your leagues and games"): NavDestination[] {
  return items.map((item) => ({
    key: `place-${item.key}`,
    label: item.label,
    path: menuItemHref(place, item.key),
    glyph: SIM_MENU_GLYPH[item.key] ?? "fantasySim",
    color: "var(--color-accent)",
    subtitle: item.key === "home" ? (place.kind === "simLeague" ? "This league's home" : home) : (SIM_MENU_SUBTITLE[item.key] ?? ""),
  }));
}
