import { moveDestination } from "./deskView";
import type { DeskMove } from "./deskTypes";

/** The league's own page for a move, with the league named in the address like every other link into a league. */
export function moveHref(move: Pick<DeskMove, "route" | "league_id" | "league_name" | "kind">): string {
  const dest = moveDestination(move);
  const id = encodeURIComponent(dest.params.leagueId);
  const name = `?name=${encodeURIComponent(dest.params.leagueName)}`;
  if (dest.name === "Waivers") return `/waivers/${id}${name}`;
  if (dest.name === "Trades") return `/trade-hub/${id}${name}`;
  return `/matchup/${id}${name}`;
}
