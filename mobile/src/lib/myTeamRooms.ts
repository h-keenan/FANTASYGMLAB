/**
 * My Team "Room strength" (docs/ui-patterns.md, "My Team"). Pure and import-free; byte-identical twin of
 * mobile/src/lib/myTeamRooms.ts. One bar per position room (QB, RB, WR, TE): the bar is the DEPTH of the room, the average
 * overall rating of its best players (top 3, QB top 2), not just the best starter. No server field carries a room score or a
 * league median, so the number is computed here from the roster rows the page already loads. A room with no rated player is
 * left out (never a zero). The two callouts come from fields that exist: "Starter at risk" from the roster rows, and
 * "Below league median" from the needs model's slot ranks (a mean slot rank worse than the middle of the league). A league
 * median tick is drawn only when a median value is supplied; none is invented. Never red: callouts are amber.
 */

export const ROOM_ORDER = ["QB", "RB", "WR", "TE"] as const;
/** How many players average into a room's depth number. */
export const ROOM_DEPTH: Record<string, number> = { QB: 2, RB: 3, WR: 3, TE: 3 };
export const MAX_ROOM_CALLOUTS = 2;

export interface RoomPlayer {
  player_id: string;
  position: string | null;
  overall_rating?: number | null;
  injury_label?: string | null;
  ruled_out?: boolean | null;
  on_bye?: boolean | null;
  start_ineligible_reason?: string | null;
}

export interface RoomSlotRank {
  rank: number;
  of: number;
}

export interface RoomNeedsInput {
  positions?: ReadonlyArray<{ position: string; slot_ranks?: ReadonlyArray<RoomSlotRank> | null; injured_starters?: ReadonlyArray<string> | null }> | null;
}

export interface RoomBar {
  position: string;
  /** Average overall of the room's best players, rounded. */
  value: number;
  /** 0..1 for the bar. */
  fill: number;
  /** League median room on the same scale, or null when no source exists (then no tick). */
  median: number | null;
  /** How many players the average used. */
  players: number;
  callout: "Starter at risk" | "Below league median" | null;
}

function finite(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

function atRisk(p: RoomPlayer): boolean {
  return Boolean((p.injury_label ?? "").trim()) || Boolean(p.ruled_out) || Boolean(p.on_bye) || p.start_ineligible_reason === "Bye";
}

/** True when the room's starter slots rank, on average, in the bottom half of the league (needs model slot ranks). */
export function belowLeagueMedian(slots: ReadonlyArray<RoomSlotRank> | null | undefined): boolean {
  const usable = (slots ?? []).filter((s) => finite(s.rank) && finite(s.of) && s.of >= 2 && s.rank >= 1);
  if (usable.length === 0) return false;
  const mean = usable.reduce((sum, s) => sum + s.rank / s.of, 0) / usable.length;
  return mean > 0.5 + 1 / (2 * usable[0].of);
}

/** The bars for the rooms that have real ratings, strongest first, with at most two callouts (on the weakest rooms). */
export function buildRoomStrength(opts: {
  /** Active roster: starters and bench (not IR or taxi). */
  roster: ReadonlyArray<RoomPlayer>;
  /** The subset that is in the starting lineup (for "Starter at risk"). */
  starters: ReadonlyArray<RoomPlayer>;
  needs?: RoomNeedsInput | null;
  /** League median room values by position, if a source ever provides them. */
  medians?: Record<string, number | null | undefined> | null;
}): RoomBar[] {
  const bars: RoomBar[] = [];
  for (const position of ROOM_ORDER) {
    const ratings = opts.roster
      .filter((p) => (p.position ?? "").toUpperCase() === position && finite(p.overall_rating) && (p.overall_rating as number) > 0)
      .map((p) => p.overall_rating as number)
      .sort((a, b) => b - a)
      .slice(0, ROOM_DEPTH[position]);
    if (ratings.length === 0) continue;
    const value = Math.round(ratings.reduce((s, r) => s + r, 0) / ratings.length);
    const median = opts.medians?.[position];
    bars.push({ position, value, fill: Math.min(1, Math.max(0, value / 100)), median: finite(median) ? median : null, players: ratings.length, callout: null });
  }
  const weakestFirst = [...bars].sort((a, b) => a.value - b.value);
  let used = 0;
  for (const bar of weakestFirst) {
    if (used >= MAX_ROOM_CALLOUTS) break;
    const needsRow = opts.needs?.positions?.find((p) => p.position === bar.position);
    const risk = opts.starters.some((p) => (p.position ?? "").toUpperCase() === bar.position && atRisk(p)) || (needsRow?.injured_starters?.length ?? 0) > 0;
    const callout = risk ? "Starter at risk" : belowLeagueMedian(needsRow?.slot_ranks) ? "Below league median" : null;
    if (callout) {
      bar.callout = callout;
      used += 1;
    }
  }
  return bars.sort((a, b) => b.value - a.value);
}

/** "depth, top 3 per room" (the QB room averages two, so the caption stays generic). */
export const ROOM_STRENGTH_COPY = { title: "Room strength", caption: "depth of each room", median: "League median room" } as const;
