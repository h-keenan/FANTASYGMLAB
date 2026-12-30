/**
 * Today's day view models: the score strip of NFL games, the matchup in large numbers and the plain lineup list. Byte-identical
 * on web and app (scripts/check_lib_twins.mjs). Pure TS, structural inputs only.
 *
 * Every figure comes from the matchup read Today already makes. The API has no league-independent NFL slate, so the strip holds
 * the real games of the players in THIS matchup (both lineups), never a made-up slate: no matchup read, no games, a bye or the
 * offseason means no strip at all. A score is drawn only when the server sent one; nothing is estimated or filled in.
 */
import { shortPlayerName } from "./playerNameDisplay.ts";

export interface DayPlayerInput {
  player_id?: string | null;
  name: string | null;
  position: string | null;
  team: string | null;
  slot?: string | null;
  injury_status?: string | null;
  injury_label?: string | null;
  actual_points?: number | null;
  projection?: { point_estimate: number | null } | null;
  game_started?: boolean | null;
  game_status?: "scheduled" | "in_progress" | "final" | null;
  game_kickoff_at?: string | null;
  game_opponent?: string | null;
  game_is_home?: boolean | null;
  game_team_score?: number | null;
  game_opponent_score?: number | null;
  game_clock_label?: string | null;
}

export interface DaySideInput {
  has_live_data?: boolean;
  starters: ReadonlyArray<DayPlayerInput>;
  real_starters?: ReadonlyArray<DayPlayerInput>;
}

export interface DayMatchupInput {
  my_team: DaySideInput | null;
  opponent: DaySideInput | null;
}

export interface DayGameSide {
  code: string;
  score: number | null;
}
export interface DayGame {
  key: string;
  away: DayGameSide;
  home: DayGameSide;
  /** "Q4 2:11", "Final" or a kickoff time ("4:25 PM"); null when the server sent none of them. */
  status: string | null;
  state: "live" | "final" | "upcoming";
  /** The kickoff instant as the server sent it; null when it sent none. */
  kickoffAt?: string | null;
  /** Made-up teams (the sample league): no crest is drawn for them. */
  fictional?: boolean;
}

const MAX_GAMES = 16;

function sidePlayers(side: DaySideInput | null): ReadonlyArray<DayPlayerInput> {
  if (!side) return [];
  return side.has_live_data && side.real_starters && side.real_starters.length > 0 ? side.real_starters : side.starters;
}

/** "4:25 PM" in the viewer's time zone; null for a missing or unreadable instant. */
export function kickoffLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

/** The real NFL games of the players in this matchup, live first, then by kickoff, finished last. */
export function todayGames(matchup: DayMatchupInput | null | undefined): DayGame[] {
  if (!matchup) return [];
  const games = new Map<string, DayGame & { kickoff: number }>();
  for (const p of [...sidePlayers(matchup.my_team), ...sidePlayers(matchup.opponent)]) {
    const team = (p.team ?? "").trim().toUpperCase();
    const opp = (p.game_opponent ?? "").trim().toUpperCase();
    if (!team || !opp || p.game_is_home == null) continue;
    const key = [team, opp].sort().join("-");
    if (games.has(key)) continue;
    const mine: DayGameSide = { code: team, score: p.game_team_score ?? null };
    const theirs: DayGameSide = { code: opp, score: p.game_opponent_score ?? null };
    const state: DayGame["state"] = p.game_status === "final" ? "final" : p.game_status === "in_progress" ? "live" : "upcoming";
    const kickoff = p.game_kickoff_at ? Date.parse(p.game_kickoff_at) : Number.POSITIVE_INFINITY;
    const status = state === "final" ? "Final" : state === "live" ? (p.game_clock_label ?? "Live") : (kickoffLabel(p.game_kickoff_at) ?? null);
    const scored = state !== "upcoming";
    games.set(key, {
      key,
      away: p.game_is_home ? { ...theirs, score: scored ? theirs.score : null } : { ...mine, score: scored ? mine.score : null },
      home: p.game_is_home ? { ...mine, score: scored ? mine.score : null } : { ...theirs, score: scored ? theirs.score : null },
      status,
      state,
      kickoffAt: p.game_kickoff_at ?? null,
      kickoff: Number.isFinite(kickoff) ? kickoff : Number.POSITIVE_INFINITY,
    });
  }
  const rank = (g: DayGame) => (g.state === "live" ? 0 : g.state === "upcoming" ? 1 : 2);
  return [...games.values()]
    .sort((a, b) => rank(a) - rank(b) || a.kickoff - b.kickoff || a.key.localeCompare(b.key))
    .slice(0, MAX_GAMES)
    .map(({ kickoff: _kickoff, ...game }) => game);
}

export interface DayLineupRow {
  key: string;
  playerId: string | null;
  name: string;
  position: string | null;
  team: string | null;
  /** The slot he fills ("QB", "FLEX"); the position when the server names no slot. */
  slot: string;
  /** "vs NE", "at NO", plus the game state ("Q4 2:11", "Final", "4:25 PM") when known. */
  sub: string | null;
  /** Points so far (his game has started) or the projection; null when the server has neither. */
  value: string | null;
  valueKind: "points" | "projected" | null;
  injury: string | null;
}

const fixed = (n: number | null | undefined): string | null => (typeof n === "number" && Number.isFinite(n) ? n.toFixed(1) : null);

/** Your lineup as plain rows: slot, "J. Surname", game line, points or projection. Empty with no lineup. */
export function todayLineupRows(matchup: DayMatchupInput | null | undefined): DayLineupRow[] {
  const players = sidePlayers(matchup?.my_team ?? null);
  return players
    .filter((p) => Boolean(p.name))
    .map((p, i) => {
      const started = p.game_started === true || p.game_status === "in_progress" || p.game_status === "final";
      const points = started ? fixed(p.actual_points) : null;
      const projected = points == null ? fixed(p.projection?.point_estimate) : null;
      const opp = (p.game_opponent ?? "").trim().toUpperCase();
      const game = opp && p.game_is_home != null ? `${p.game_is_home ? "vs" : "at"} ${opp}` : null;
      const state = p.game_status === "final" ? "Final" : p.game_status === "in_progress" ? (p.game_clock_label ?? "Live") : kickoffLabel(p.game_kickoff_at);
      const injury = p.injury_status && p.injury_status.toLowerCase() !== "active" ? (p.injury_label || p.injury_status) : null;
      return {
        key: `${p.player_id ?? p.name}-${i}`,
        playerId: p.player_id ?? null,
        name: shortPlayerName(p.name),
        position: p.position,
        team: p.team,
        slot: (p.slot ?? p.position ?? "").toUpperCase(),
        sub: [game, state].filter(Boolean).join(", ") || null,
        value: points ?? projected,
        valueKind: points != null ? "points" : projected != null ? "projected" : null,
        injury,
      };
    });
}

export interface DayBigSide {
  /** The large number: live points once games started, else the projection; null when there is neither. */
  big: string | null;
  /** "118 projected" under live points, "projected" under a projection, null otherwise. */
  sub: string | null;
}
export interface DayBigNumbers {
  me: DayBigSide;
  them: DayBigSide;
}

export interface DayLineInput {
  myProjected: number | null;
  opponentProjected: number | null;
  live: { mine: number; opponent: number } | null;
  beforeKickoff?: boolean;
}

/** Your matchup in large numbers. Before any kickoff the real score is 0.0 and is not drawn: the projection is the number. */
export function todayBigNumbers(line: DayLineInput): DayBigNumbers {
  const side = (live: number | null, projected: number | null): DayBigSide => {
    if (line.live && !line.beforeKickoff && live != null) {
      return { big: live.toFixed(1), sub: projected != null ? `${Math.round(projected)} projected` : null };
    }
    return projected != null ? { big: projected.toFixed(1), sub: "projected" } : { big: null, sub: null };
  };
  return { me: side(line.live?.mine ?? null, line.myProjected), them: side(line.live?.opponent ?? null, line.opponentProjected) };
}
