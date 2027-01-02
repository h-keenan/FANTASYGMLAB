// Shared (web + mobile twin): the adapter between a Fantasy Sim player payload and the
// real Player Quick View. The sim never renders its own bespoke player block; it feeds
// these values to the same quick view (hero tiles, weekly chart, trends) and the same
// section components, so the two can not drift apart.

import { simDraftRowChips } from "./simDraft";
import { simPlayerTags, type SimGameTone, type SimGamePlayer, type SimPlayerDetailResponse, type SimRosSummary } from "./simGame";
import { simGradeOf, type SimGradeInput } from "./simGrade";
import { isFlatProjection, type WeeklyActualPoint, type WeeklyProjectionPoint } from "./weeklyProjection";

/**
 * What the hero shows for a sim player: ONE letter grade (never the numeric Player score ring, the Value tile or an
 * overall / position rank: those would hand out the model's hidden rating). Null when there is no grade.
 */
export function simHeroGrade(player: SimGradeInput): SimGradeInput | null {
  return simGradeOf(player);
}

/** Did the server (or, for an older server, the weeks themselves) say the projection never changes week to week? */
export function simProjectionIsFlat(detail: Pick<SimPlayerDetailResponse, "weeks" | "projection_flat">): boolean {
  if (typeof detail.projection_flat === "boolean") return detail.projection_flat;
  const playable = (detail.weeks ?? []).filter((w) => !w.bye && !w.out).map((w) => ({ mean: w.projection, floor: w.floor, ceiling: w.ceiling }));
  return isFlatProjection(playable);
}

/** "Rest of season: 2.2 ppg (0.6-3.8)". */
export function simRosLine(ros: Pick<SimRosSummary, "mean" | "floor" | "ceiling">): string {
  return `Rest of season: ${ros.mean.toFixed(1)} ppg (${ros.floor.toFixed(1)}-${ros.ceiling.toFixed(1)})`;
}

/** "Bye week 7 · Out weeks 3-4" or null when nothing is notable. */
export function simAvailabilityLine(ros: Pick<SimRosSummary, "bye_week" | "out_weeks">): string | null {
  const bits: string[] = [];
  if (ros.bye_week) bits.push(`Bye week ${ros.bye_week}`);
  const out = ros.out_weeks ?? [];
  if (out.length > 0) bits.push(out.length === 1 ? `Out week ${out[0]}` : `Out weeks ${out[0]}-${out[out.length - 1]}`);
  return bits.length > 0 ? bits.join(" · ") : null;
}

/** Actual points so far this sim season, for the shared weekly chart. */
export function simActualPoints(detail: Pick<SimPlayerDetailResponse, "history">): WeeklyActualPoint[] {
  return (detail.history ?? []).map((h) => ({ week: h.week, points: h.points }));
}

/**
 * The rest-of-season band for the chart, only when it truly varies by week; a flat projection
 * returns null and the sheet shows the one-line summary instead. Bye and out weeks are left out
 * of the band (gaps), not drawn as zeros.
 */
export function simProjectionBand(detail: Pick<SimPlayerDetailResponse, "weeks" | "projection_flat">): WeeklyProjectionPoint[] | null {
  if (simProjectionIsFlat(detail)) return null;
  const pts = (detail.weeks ?? []).filter((w) => !w.bye && !w.out).map((w) => ({ week: w.week, mean: w.projection, floor: w.floor, ceiling: w.ceiling }));
  return pts.length > 0 ? pts : null;
}

/** The projection band even when it is flat (a steady line with its floor/ceiling): the Outlook chart always has something to draw. Bye and out weeks are gaps. */
export function simOutlookBand(detail: Pick<SimPlayerDetailResponse, "weeks">): WeeklyProjectionPoint[] | null {
  const pts = (detail.weeks ?? []).filter((w) => !w.bye && !w.out).map((w) => ({ week: w.week, mean: w.projection, floor: w.floor, ceiling: w.ceiling }));
  return pts.length > 0 ? pts : null;
}

/**
 * The Sim player's weekly series in the ONE shape the shared `WeeklyPointsPanel` / `WeeklyPointsChart` take (the same shape the Desk
 * PQV feeds it): actual weeks, the projection band, and the gap kinds (bye, injured) so the chart draws the same honest dashed
 * gaps and break markers as the Desk chart. There is no Sim-specific chart component.
 */
export function simWeeklySeries(detail: Pick<SimPlayerDetailResponse, "history" | "weeks" | "ros">): {
  weeks: { week: number; fantasy_points_ppr: number | null; snap_share: null }[];
  projection: WeeklyProjectionPoint[] | null;
  byeWeeks: number[];
  injuredWeeks: number[];
} {
  const future = detail.weeks ?? [];
  const bye = new Set<number>(future.filter((w) => w.bye).map((w) => w.week));
  if (detail.ros?.bye_week) bye.add(detail.ros.bye_week);
  return {
    weeks: simActualPoints(detail).map((a) => ({ week: a.week, fantasy_points_ppr: a.points, snap_share: null })),
    projection: simOutlookBand(detail),
    byeWeeks: [...bye],
    injuredWeeks: future.filter((w) => w.out && !w.bye).map((w) => w.week),
  };
}

export interface SimHeaderTag {
  key: string;
  label: string;
  tone: SimGameTone;
}

/**
 * The tags the Player Quick View header shows for a sim player: exactly the ones his list row shows (the single injury chip,
 * then block / owner (Free agent, Your team, an AI team) / role), so opening a tag you could not read on the list tells you what it
 * was (coridian_, 2026-11-14: "the tag is not there whatsoever, and it should also have the Free agent tag"). One owner for the
 * injury: the header does not add a second "Health: Out" chip next to it.
 */
export function simHeaderTags(player: SimGamePlayer): SimHeaderTag[] {
  const injury = simDraftRowChips(player).map((c) => ({ key: c.key, label: c.label, tone: c.tone }));
  return [...injury, ...(simPlayerTags(player) ?? [])];
}

// ---------------------------------------------------------------------------
// Hero tiles, outlook tiles and the profile read for players without a scouting report (2026-11-14 UI pass).

export interface SimTile {
  label: string;
  value: string;
  note: string;
  /** What the quick view prints under the figure when the name alone does not say what it counts. */
  caption?: string;
  percentile: null;
}

const ROS_CAPTION = "Pts/game · rest of season";

function pts(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? (Math.round(n * 10) / 10).toFixed(1) : "—";
}

/**
 * The three numbers under a sim player's name in place of the real app's Value, next game and Projected (the sim never shows
 * the model's value and has no real usage feed): what he projects for his next game, for the rest of the season (a dash
 * until that answer arrives, so the row keeps its place) and where the market (ADP) has him. The rest-of-season range is the one for his
 * AVERAGE (narrower than one game's); an older server does not send it, and then no range shows, never the single game's again.
 */
export function simHeroTiles(player: Pick<SimGamePlayer, "projection" | "next_projection" | "projection_note" | "status" | "out_weeks" | "floor" | "ceiling" | "adp">, ros?: Pick<SimRosSummary, "mean" | "avg_floor" | "avg_ceiling"> | null): SimTile[] {
  const out = player.projection_note === "out" || player.status === "out";
  const bye = player.projection_note === "bye" || (!out && player.status === "bye");
  const week: SimTile = out
    ? { label: "This week", value: "Out", note: player.out_weeks > 0 ? `${player.out_weeks} ${player.out_weeks === 1 ? "week" : "weeks"}` : "Not playing", percentile: null }
    : bye
      ? { label: "This week", value: "Bye", note: player.next_projection != null ? `Next ${pts(player.next_projection)}` : "Not playing", percentile: null }
      : { label: "This week", value: pts(player.projection), note: `${pts(player.floor)}-${pts(player.ceiling)} range`, percentile: null };
  const adp: SimTile = {
    label: "ADP",
    value: player.adp != null ? String(Math.round(player.adp)) : "—",
    note: player.adp == null ? "No ADP" : "",
    percentile: null,
  };
  const rest: SimTile = ros
    ? { label: "Rest of season", value: pts(ros.mean), note: ros.avg_floor != null && ros.avg_ceiling != null ? `${pts(ros.avg_floor)}-${pts(ros.avg_ceiling)} average` : "", caption: ROS_CAPTION, percentile: null }
    : { label: "Rest of season", value: "—", note: "", caption: ROS_CAPTION, percentile: null };
  return [week, rest, adp];
}

/** Rest-of-season tiles for the Outlook tab: per game, range, games left and availability. */
export function simOutlookTiles(ros: SimRosSummary | null | undefined): SimTile[] {
  if (!ros) return [];
  const availability = simAvailabilityLine(ros);
  return [
    { label: "Per game", value: pts(ros.mean), note: "rest of season", percentile: null },
    { label: "One-game range", value: `${pts(ros.floor)}-${pts(ros.ceiling)}`, note: ros.mean > 0 && ros.ceiling - ros.floor > ros.mean * 1.6 ? "boom or bust" : "steady", percentile: null },
    { label: "Games left", value: String(ros.playable_weeks ?? ros.weeks_left ?? 0), note: ros.weeks_left > (ros.playable_weeks ?? 0) ? `of ${ros.weeks_left} weeks` : "healthy weeks", percentile: null },
    { label: "Availability", value: availability ? (ros.out_weeks?.length ? "Misses time" : "Bye ahead") : "Clear", note: availability ?? "No bye or injury ahead", percentile: null },
  ];
}

export type SimAgePhase = "rising" | "prime" | "declining" | "late";

/** Typical windows by position: last age of each phase. Football convention, not a model output. */
const AGE_WINDOWS: Record<string, [number, number, number]> = {
  QB: [25, 34, 37],
  RB: [23, 27, 29],
  WR: [24, 29, 32],
  TE: [25, 30, 33],
  K: [26, 38, 41],
};

export function simAgePhase(pos: string, age: number | null | undefined): { phase: SimAgePhase; label: string; tone: SimGameTone; line: string } | null {
  if (age == null) return null;
  const w = AGE_WINDOWS[pos] ?? AGE_WINDOWS.WR;
  if (age <= w[0]) return { phase: "rising", label: "Rising", tone: "accent", line: `Age ${age}: still climbing for a ${pos}.` };
  if (age <= w[1]) return { phase: "prime", label: "Prime", tone: "success", line: `Age ${age}: inside the usual ${pos} prime.` };
  if (age <= w[2]) return { phase: "declining", label: "Declining", tone: "warning", line: `Age ${age}: past the usual ${pos} prime; production tends to slip.` };
  return { phase: "late", label: "Late career", tone: "danger", line: `Age ${age}: late for a ${pos}; retirement is a real risk.` };
}

export interface SimProfileRead {
  /** Heading badge, e.g. "Prime". */
  phase: { label: string; tone: SimGameTone } | null;
  chips: { key: string; label: string }[];
  tiles: SimTile[];
  /** Plain sentences, one per line: age, steadiness, market. */
  lines: string[];
}

/**
 * The Scouting tab for a player who has no generated scouting report (every veteran): a profile read built only from fields
 * the game already sends (age window, per-game range, ADP gap, production). No model value is used or shown.
 */
export function simProfileRead(player: Pick<SimGamePlayer, "pos" | "age" | "grade" | "grade_uncertain" | "adp" | "projection" | "ros_mean" | "floor" | "ceiling" | "games" | "ppg" | "season_points" | "last_week" | "team">): SimProfileRead {
  const age = simAgePhase(player.pos, player.age);
  const base = player.ros_mean ?? player.projection;
  const spread = base > 0 ? (player.ceiling - player.floor) / base : 0;
  const steady = spread > 1.6 ? { label: "Boom or bust", line: "A wide week-to-week range: he wins or loses weeks on his own." } : spread < 1 ? { label: "Steady", line: "A tight range: you know roughly what you get each week." } : { label: "Balanced", line: "A normal range between his floor and ceiling." };
  const chips = [{ key: "steady", label: steady.label }, ...(player.team ? [{ key: "team", label: player.team }] : [])];
  // The sheet header owns grade, ADP and this week's projection; a tile here would repeat it (or sit empty as "—").
  const tiles: SimTile[] = [
    { label: "Age", value: player.age != null ? String(player.age) : "—", note: age ? age.label : "Unknown", percentile: null },
    { label: "One-game range", value: `${pts(player.floor)}-${pts(player.ceiling)}`, note: steady.label.toLowerCase(), percentile: null },
  ];
  const lines = [age?.line, steady.line, (player.games ?? 0) > 0 ? `${pts(player.season_points ?? 0)} points in ${player.games} ${player.games === 1 ? "game" : "games"}${player.ppg != null ? ` (${pts(player.ppg)} ppg)` : ""}.` : null].filter((l): l is string => Boolean(l));
  return { phase: age ? { label: age.label, tone: age.tone } : null, chips, tiles, lines };
}
