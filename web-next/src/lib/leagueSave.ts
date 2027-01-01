import type { SaveLeagueResponse } from "@/lib/api";

/** Honest copy for the saved-league cap (modules/saved_leagues.py). */
export const LEAGUE_CAP_UPSELL = {
  title: "Add more leagues with Pro",
  body: "Free includes 1 league. Upgrade to add more.",
};

/** Messages for every non-cap refusal reason POST /v1/leagues/save returns. */
const SAVE_FAILURE_COPY: Record<string, string> = {
  league_not_found: "That league didn't load just now. Please try again.",
  provider_unavailable: "Sleeper is temporarily unreachable, so we could not check that league. Wait a moment and try again.",
  provider_rate_limited: "Sleeper is limiting requests right now. Wait a minute and try again.",
  provider_bad_response: "Sleeper sent back something we could not read. Try again in a moment.",
  espn_team_not_selected: "Pick which team is yours first.",
  replace_failed: "Could not swap the leagues just now. Your other league is still on your account. Try again.",
  replace_league_not_found: "That league is no longer on your account. Reload and try again.",
  mapping_too_low: "Too few of this league's players matched FantasyDesk's player list to value it accurately.",
};

export function saveFailureMessage(reason: string | undefined): string {
  return (reason && SAVE_FAILURE_COPY[reason]) || "Could not save that league right now. Please try again in a moment.";
}

/** A save only counts when the server said ok. A failed save must never open the league. */
export function isSaveFailure(saved: SaveLeagueResponse | null | undefined): boolean {
  return !saved || saved.ok !== true;
}
