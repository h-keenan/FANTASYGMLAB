/**
 * Pure logic for the fantasy playoff strength-of-schedule table: the shape of GET /v1/public/playoff-sos (anonymous,
 * modules/public_playoff_sos.py), its parser, the per-position ranking and the compact summary. Import-free, byte-identical
 * twin of mobile/src/lib/playoffSosView.ts. The web page (/fantasy-playoff-strength-of-schedule) and the app's Playoff Odds
 * panel both read it, so they never disagree on rank, wording or which rows are favorable.
 */

import { formatSigned } from "./displayFormat.ts";
export const SOS_POSITIONS = ["QB", "RB", "WR", "TE"] as const;
export type SosPosition = (typeof SOS_POSITIONS)[number];

export interface SosPositionRow {
  avg_points_allowed: number;
  vs_league_avg_pct: number;
  rank_easiest: number | null;
  of: number | null;
}

export interface SosOpponent {
  week: number;
  opponent: string | null;
  is_home: boolean | null;
}

export interface SosTeam {
  team: string;
  confidence: string | null;
  opponents: SosOpponent[];
  by_position: Partial<Record<SosPosition, SosPositionRow>>;
}

export interface PlayoffSos {
  status: "ok" | "unavailable";
  unavailable_reason: string | null;
  generated_at: string;
  season: number;
  weeks: number[];
  methodology: string;
  teams: SosTeam[];
}

function isTeam(value: unknown): value is SosTeam {
  if (!value || typeof value !== "object") return false;
  const t = value as Record<string, unknown>;
  return typeof t.team === "string" && Array.isArray(t.opponents) && !!t.by_position && typeof t.by_position === "object";
}

export function parsePlayoffSos(value: unknown): PlayoffSos | null {
  if (!value || typeof value !== "object") return null;
  const b = value as Record<string, unknown>;
  if (typeof b.generated_at !== "string" || typeof b.season !== "number" || !Array.isArray(b.weeks)) return null;
  const teams = Array.isArray(b.teams) ? b.teams.filter(isTeam) : [];
  return {
    status: b.status === "ok" && teams.length > 0 ? "ok" : "unavailable",
    unavailable_reason: typeof b.unavailable_reason === "string" ? b.unavailable_reason : null,
    generated_at: b.generated_at,
    season: b.season,
    weeks: (b.weeks as unknown[]).filter((w): w is number => typeof w === "number"),
    methodology: typeof b.methodology === "string" ? b.methodology : "",
    teams,
  };
}

/** Teams for one position, easiest schedule first (rank_easiest 1 = most points allowed). */
export function rankedAt(sos: PlayoffSos, position: SosPosition): { team: SosTeam; row: SosPositionRow }[] {
  return sos.teams
    .flatMap((team) => {
      const row = team.by_position[position];
      return row && row.rank_easiest !== null ? [{ team, row }] : [];
    })
    .sort((a, b) => (a.row.rank_easiest as number) - (b.row.rank_easiest as number) || a.team.team.localeCompare(b.team.team));
}

/** "W15 vs DEN, W16 @LV, W17 BYE" */
export function scheduleLine(team: SosTeam): string {
  return team.opponents
    .map((o) => (o.opponent ? `W${o.week} ${o.is_home ? "vs" : "@"} ${o.opponent}` : `W${o.week} BYE`))
    .join(", ");
}

/** A page is only worth showing with a near-full league of rated teams. */
export function hasUsableSos(sos: PlayoffSos | null): sos is PlayoffSos {
  return !!sos && sos.status === "ok" && sos.teams.length >= 16;
}

/** "Weeks 15 to 17" (falls back to the usual playoff weeks). */
export function sosWeeksLabel(sos: PlayoffSos | null): string {
  const w = sos?.weeks && sos.weeks.length > 0 ? sos.weeks : [15, 16, 17];
  return `Weeks ${w[0]} to ${w[w.length - 1]}`;
}

/** "+12.3% vs avg" / "-4.0% vs avg". Positive means opponents allow more than average, which is favorable. */
export function vsAvgLine(pct: number): string {
  return `${formatSigned(pct, 1)}% vs avg`;
}

/** The collapsed summary: the weeks and the easiest schedule at each position, e.g. ["Weeks 15 to 17", "QB DEN", "RB LV"]. */
export function sosSummaryTexts(sos: PlayoffSos): string[] {
  const out = [sosWeeksLabel(sos)];
  for (const pos of SOS_POSITIONS) {
    const first = rankedAt(sos, pos)[0];
    if (first) out.push(`${pos} ${first.team.team}`);
  }
  return out;
}

/** The expanded body: per position, the easiest few teams with their opponents. */
export function sosTopRows(sos: PlayoffSos, count = 3): { pos: SosPosition; rows: { team: string; rank: number; schedule: string; pct: number; favorable: boolean }[] }[] {
  return SOS_POSITIONS.map((pos) => ({
    pos,
    rows: rankedAt(sos, pos)
      .slice(0, count)
      .map(({ team, row }) => ({
        team: team.team,
        rank: row.rank_easiest as number,
        schedule: scheduleLine(team),
        pct: row.vs_league_avg_pct,
        favorable: row.vs_league_avg_pct > 0,
      })),
  })).filter((g) => g.rows.length > 0);
}
