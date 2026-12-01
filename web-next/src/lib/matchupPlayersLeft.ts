/**
 * "Players left" on the Matchup page: the starters on EITHER roster whose NFL game has not finished, with the game clock and the
 * points so far (live) or the projection (not started). Only players from the two rosters are read, so a game appears only
 * because one of the two teams has a player in it. Pure; web only (the app's Matchup still shows its own Games row).
 */

export interface PlayersLeftSource {
  player_id: string | null;
  name: string | null;
  position: string | null;
  team: string | null;
  tier: string | null;
  actual_points?: number | null;
  game_status?: "scheduled" | "in_progress" | "final" | null;
  game_final?: boolean | null;
  ruled_out?: boolean | null;
  game_clock_label?: string | null;
  game_opponent?: string | null;
  game_kickoff_at?: string | null;
  projection?: { status?: string | null; point_estimate?: number | null } | null;
}

export interface PlayersLeftSide {
  has_live_data: boolean;
  real_starters: ReadonlyArray<PlayersLeftSource>;
  starters: ReadonlyArray<PlayersLeftSource>;
}

export interface PlayerLeft {
  key: string;
  playerId: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier: string | null;
  /** In progress (real clock + points so far) or still to kick off (kickoff + projection). */
  status: "live" | "upcoming";
  /** "Q4 1:02" while live, the kickoff time ("Sun 4:25 PM") before. */
  clock: string | null;
  /** Points so far (live); null before kickoff. */
  points: number | null;
  projected: number | null;
}

export interface PlayersLeft {
  mine: PlayerLeft[];
  opponent: PlayerLeft[];
  /** Distinct NFL games in progress among those players. */
  liveGames: number;
  /** The first live game's clock, for the module header. */
  clock: string | null;
}

export function kickoffLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const day = at.toLocaleDateString("en-US", { weekday: "short" });
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${day} ${time}`;
}

function isDone(p: PlayersLeftSource): boolean {
  return p.game_final === true || p.game_status === "final" || p.ruled_out === true || p.projection?.status === "bye_week";
}

function collect(side: PlayersLeftSide, tag: string): { list: PlayerLeft[]; games: Set<string> } {
  const source = side.has_live_data ? side.real_starters : side.starters;
  const list: PlayerLeft[] = [];
  const games = new Set<string>();
  source.forEach((p, index) => {
    if (!p.name || isDone(p)) return;
    const live = p.game_status === "in_progress";
    if (live && p.team && p.game_opponent) games.add([p.team, p.game_opponent].map((t) => t.toUpperCase()).sort().join("-"));
    list.push({
      key: `${tag}:${p.player_id ?? p.name}:${index}`,
      playerId: p.player_id,
      name: p.name,
      position: p.position,
      team: p.team,
      tier: p.tier,
      status: live ? "live" : "upcoming",
      clock: live ? (p.game_clock_label ?? null) : kickoffLabel(p.game_kickoff_at),
      points: live && typeof p.actual_points === "number" ? p.actual_points : null,
      projected: typeof p.projection?.point_estimate === "number" ? p.projection.point_estimate : null,
    });
  });
  // Live games first, then the soonest kickoff order the source already carries.
  list.sort((a, b) => Number(b.status === "live") - Number(a.status === "live"));
  return { list, games };
}

export function playersLeftFromMatchup(mine: PlayersLeftSide, opponent: PlayersLeftSide): PlayersLeft {
  const a = collect(mine, "mine");
  const b = collect(opponent, "opp");
  const games = new Set([...a.games, ...b.games]);
  const clock = [...a.list, ...b.list].find((p) => p.status === "live" && p.clock)?.clock ?? null;
  return { mine: a.list, opponent: b.list, liveGames: games.size, clock };
}
