import type { RankedPlayer, WaiverPlayer } from "./api";

/**
 * Adapts a server-search match (/players/search?available_only=true, the
 * /rankings row shape) into a WaiverPlayer row for the Waivers list. The
 * wire-only signals the search does not compute (matchup, trending, injury
 * fit) get neutral values, and wire-relative ranks are null rather than
 * passing off league-global ranks as wire ranks; OVR is already the same
 * league-pool percentile Waivers shows.
 */
export function waiverPlayerFromRankedPlayer(player: RankedPlayer): WaiverPlayer {
  return {
    player_id: player.player_id,
    name: player.name,
    position: player.position,
    team: player.team,
    age: player.age,
    status: player.status,
    injury_status: player.injury_status,
    tier: player.tier,
    opportunity_label: player.opportunity_label,
    score: player.score,
    position_rank: null,
    overall_rank: null,
    stale_free_agent: false,
    injury_replacement_fit: false,
    injury_replacement_note: "",
    sleeper_trending_add: false,
    sleeper_trending_add_count: null,
    sleeper_trending_add_rank: null,
    opponent: null,
    opponent_is_home: null,
    opponent_defense_tier: null,
    overall_rating: player.overall_rating ?? null,
  };
}

/**
 * The loaded free-agent list plus any free agents the server search found beyond it. The loaded list keeps its order and
 * the extras follow. A match already in the list is not repeated, and a player on the user's own roster is never added
 * (`rosteredIds`): the search is asked for free agents only, and this is the second lock on that rule.
 */
export function waiverPoolWithSearch(
  pool: readonly WaiverPlayer[],
  matches: readonly RankedPlayer[],
  rosteredIds: ReadonlySet<string> = new Set(),
): WaiverPlayer[] {
  if (matches.length === 0) return [...pool];
  const seen = new Set(pool.map((p) => p.player_id));
  const extras = matches
    .filter((p) => !seen.has(p.player_id) && !rosteredIds.has(p.player_id))
    .map(waiverPlayerFromRankedPlayer);
  return extras.length === 0 ? [...pool] : [...pool, ...extras];
}
