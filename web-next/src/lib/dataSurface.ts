/**
 * Pure formatters for the second data-surfacing pass (trade injury timing, lineup model, pick valuation, needs model, live
 * draft ADP). Same contract as `computedSurface.ts`: every function returns null / [] when its field is missing, so the UI
 * hides instead of inventing a number. Byte-identical web/app twin (`scripts/check_lib_twins.mjs`, IDENTICAL).
 */

import type { SurfaceChip } from "./computedSurface";

function finite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 10 && mod100 <= 20) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

// ---- Trade Analyzer: injury timing ---------------------------------------------------------------------------------

export interface InjuryLineLike {
  player_id: string;
  name?: string | null;
  side?: string | null;
  status?: string | null;
  estimated_weeks_out?: number | null;
  estimated_weeks_low?: number | null;
  estimated_weeks_high?: number | null;
  season_ending?: boolean | null;
  unconfirmed?: boolean | null;
  listed_value?: number | null;
  healthy_value?: number | null;
  availability_cost?: number | null;
}

/** The server's injury line for a player id (null when the player has none). */
export function injuryLineFor<T extends InjuryLineLike>(lines: readonly T[] | null | undefined, playerId: string | null | undefined): T | null {
  if (!playerId) return null;
  return (lines ?? []).find((l) => l.player_id === playerId) ?? null;
}

/** "OUT ~4-8 wk" / "OUT ~6 wk" / "OUT for season"; null when the server gave no timing at all. */
export function injuryTimingLabel(line: InjuryLineLike | null | undefined): string | null {
  if (!line) return null;
  if (line.season_ending) return "OUT for season";
  const low = line.estimated_weeks_low;
  const high = line.estimated_weeks_high;
  if (finite(low) && finite(high) && low > 0 && high > low) return `OUT ~${Math.round(low)}-${Math.round(high)} wk`;
  const weeks = finite(line.estimated_weeks_out) && line.estimated_weeks_out > 0 ? line.estimated_weeks_out : finite(high) && high > 0 ? high : null;
  return weeks === null ? null : `OUT ~${Math.round(weeks)} wk`;
}

/** The value the injury takes off the price (a negative number for a Delta); null when nothing was priced in. */
export function injuryValueCost(line: InjuryLineLike | null | undefined): number | null {
  const cost = line?.availability_cost;
  return finite(cost) && cost > 0 ? -Math.round(cost) : null;
}

/** "Listed 1,100 vs healthy 1,450" for the expansion; null unless both numbers exist and differ. */
export function injuryHealthyNote(line: InjuryLineLike | null | undefined): string | null {
  if (!line || !finite(line.listed_value) || !finite(line.healthy_value) || line.listed_value === line.healthy_value) return null;
  return `Priced at ${fmtInt(line.listed_value)} after injury, ${fmtInt(line.healthy_value)} if healthy`;
}

// ---- Trade Analyzer: lineup model ----------------------------------------------------------------------------------

export interface LineupModelLike {
  points?: { ros_delta?: number | null; per_week_delta?: number | null } | null;
  worst_position?: string | null;
  pickup?: { name?: string | null; position?: string | null; expected_ppg?: number | null; points_recovered_ros?: number | null } | null;
  uncertainty?: { sigma_points?: number | null } | null;
  win_now_delta?: number | null;
  future_delta?: number | null;
}

/** "±5" (whole points from 1 up, one decimal below); null for a missing or zero spread. */
export function lineupSigmaLabel(model: LineupModelLike | null | undefined): string | null {
  const s = model?.uncertainty?.sigma_points;
  if (!finite(s) || s <= 0) return null;
  return `±${s >= 1 ? Math.round(s) : s.toFixed(1)}`;
}

export interface LineupSurface {
  sigma: string | null;
  perWeek: number | null;
  /** "Weakest spot after: TE" chip. */
  worst: SurfaceChip | null;
  /** The best free agent at that spot and the points he wins back over the rest of the season. */
  pickup: { text: string; recovers: number } | null;
  /** Value points the trade moves win-now vs the future (both shown only when either is non-zero). */
  split: { now: number; future: number } | null;
}

export function lineupSurface(model: LineupModelLike | null | undefined): LineupSurface | null {
  if (!model) return null;
  const sigma = lineupSigmaLabel(model);
  const perWeek = finite(model.points?.per_week_delta) ? model.points!.per_week_delta! : null;
  const pos = (model.worst_position ?? "").trim();
  const worst: SurfaceChip | null = pos ? { key: "worst", label: `Weakest spot after: ${pos}`, tone: "warning" } : null;
  const p = model.pickup;
  const rec = p?.points_recovered_ros;
  const pickup = p && finite(rec) && rec >= 0.5 && (p.name ?? "").trim() ? { text: `Waiver pickup ${p.name!.trim()} recovers`, recovers: Math.round(rec * 10) / 10 } : null;
  const now = model.win_now_delta;
  const fut = model.future_delta;
  const split = finite(now) && finite(fut) && (now !== 0 || fut !== 0) ? { now, future: fut } : null;
  if (!sigma && perWeek === null && !worst && !pickup && !split) return null;
  return { sigma, perWeek, worst, pickup, split };
}

// ---- Pick valuation ------------------------------------------------------------------------------------------------

export interface PickValuationLike {
  score?: number | null;
  base_score?: number | null;
  years_out?: number | null;
  future_discount?: number | null;
  team_modifier?: number | null;
  format_multiplier?: number | null;
  class_strength_multiplier?: number | null;
  prospect_strength_multiplier?: number | null;
  projected_slot_percentile?: number | null;
  slot_percentile?: number | null;
  early_probability?: number | null;
  mid_probability?: number | null;
  late_probability?: number | null;
  projection_confidence?: number | null;
  projected_pick_range?: string | null;
}

export interface PickBucket {
  key: "early" | "mid" | "late";
  label: string;
  /** Whole percent, 0-100. */
  pct: number;
}

/** Early / mid / late landing odds in board order; [] unless at least one probability exists. */
export function pickBuckets(pick: PickValuationLike | null | undefined): PickBucket[] {
  if (!pick) return [];
  const rows: Array<[PickBucket["key"], string, number | null | undefined]> = [
    ["early", "Early", pick.early_probability],
    ["mid", "Mid", pick.mid_probability],
    ["late", "Late", pick.late_probability],
  ];
  const out = rows.filter((r): r is [PickBucket["key"], string, number] => finite(r[2]) && r[2] >= 0 && r[2] <= 1).map(([key, label, p]) => ({ key, label, pct: Math.round(p * 100) }));
  return out;
}

/** "Slot percentile 72: earlier in the round" (the 0-1 server share as a whole number); null when missing. */
export function pickSlotLabel(pick: PickValuationLike | null | undefined): string | null {
  const v = pick?.projected_slot_percentile ?? pick?.slot_percentile;
  return finite(v) && v >= 0 && v <= 1 ? `Slot percentile ${Math.round(v * 100)} (higher = earlier in the round)` : null;
}

export interface PickFactor {
  key: string;
  label: string;
  multiplier: number;
}

const PICK_FACTORS: Array<[string, string, keyof PickValuationLike]> = [
  ["future", "future discount", "future_discount"],
  ["team", "team strength", "team_modifier"],
  ["format", "league format", "format_multiplier"],
  ["class", "class strength", "class_strength_multiplier"],
  ["prospect", "prospects", "prospect_strength_multiplier"],
];

/** The multipliers that actually move the value (neutral 1.00 factors are left out), in the order the server applies them. */
export function pickFactors(pick: PickValuationLike | null | undefined): PickFactor[] {
  if (!pick) return [];
  const out: PickFactor[] = [];
  for (const [key, label, field] of PICK_FACTORS) {
    const m = pick[field];
    if (finite(m) && m > 0 && Math.abs(m - 1) >= 0.005) out.push({ key, label, multiplier: m });
  }
  return out;
}

/** "Value 1,240 = base 1,500 × 0.83 future discount × 1.05 class strength"; null without a base and a value. */
export function pickFormulaLine(pick: PickValuationLike | null | undefined): string | null {
  if (!pick || !finite(pick.score) || !finite(pick.base_score)) return null;
  const factors = pickFactors(pick).map((f) => `× ${f.multiplier.toFixed(2)} ${f.label}`);
  return `Value ${fmtInt(pick.score)} = base ${fmtInt(pick.base_score)}${factors.length ? ` ${factors.join(" ")}` : ""}`;
}

/** True when the pick carries any of the valuation breakdown (so a tap-to-expand is worth drawing). */
export function hasPickBreakdown(pick: PickValuationLike | null | undefined): boolean {
  return pickBuckets(pick).length > 0 || pickFormulaLine(pick) !== null || pickSlotLabel(pick) !== null;
}

/** "High · 62%" from the model's own `projection_confidence` (the mass on the likeliest bucket); null when missing. */
export function pickConfidenceLabel(pick: PickValuationLike | null | undefined): string | null {
  const c = pick?.projection_confidence;
  if (!finite(c) || c < 0 || c > 1) return null;
  const word = c >= 0.6 ? "High" : c >= 0.45 ? "Moderate" : "Low";
  return `${word} confidence · ${Math.round(c * 100)}%`;
}

// ---- Needs model ----------------------------------------------------------------------------------------------------

export interface NeedsSlotRankLike {
  slot: string;
  rank: number;
  of: number;
  pct?: number | null;
}

export interface NeedsPositionLike {
  position: string;
  tier?: string | null;
  weakest_slot?: NeedsSlotRankLike | null;
  slot_ranks?: readonly NeedsSlotRankLike[] | null;
  depth_short?: number | null;
  aging_starters?: readonly string[] | null;
  future_gap?: boolean | null;
}

export interface NeedsModelLike {
  weakest_position?: string | null;
  no_need?: boolean | null;
  positions?: readonly NeedsPositionLike[] | null;
}

/** "WR2 ranks 9th of 12": where one starter slot sits against the same slot on every team. */
export function slotRankText(slot: NeedsSlotRankLike | null | undefined): string | null {
  if (!slot || !finite(slot.rank) || !finite(slot.of) || slot.of < 2 || slot.rank < 1 || !(slot.slot ?? "").trim()) return null;
  return `${slot.slot} ranks ${ordinal(slot.rank)} of ${slot.of}`;
}

/** A slot in the top third of the league reads green, the bottom third amber, the middle neutral (a rank, not a probability). */
function slotRankTone(slot: NeedsSlotRankLike): SurfaceChip["tone"] {
  const third = slot.of / 3;
  if (slot.rank <= third) return "success";
  if (slot.rank > slot.of - third) return "warning";
  return "neutral";
}

export interface NeedsRoom {
  position: string;
  chips: SurfaceChip[];
  /** Every starter slot's rank, in one line ("WR1 3rd of 12 · WR2 9th of 12"). */
  slotLine: string | null;
}

/** The numbers behind one position room's need: its weakest slot, short depth, aging starters and the future gap. */
export function needsRoom(model: NeedsModelLike | null | undefined, position: string): NeedsRoom | null {
  const row = (model?.positions ?? []).find((p) => p.position === position);
  if (!row) return null;
  const chips: SurfaceChip[] = [];
  const weakest = slotRankText(row.weakest_slot ?? null);
  if (weakest && row.weakest_slot) {
    chips.push({ key: "rank", label: weakest, tone: slotRankTone(row.weakest_slot) });
  }
  const short = row.depth_short;
  if (finite(short) && short > 0) chips.push({ key: "depth", label: `Short ${short} deep`, tone: "warning" });
  const aging = (row.aging_starters ?? []).filter((n) => (n ?? "").trim());
  if (aging.length > 0) chips.push({ key: "aging", label: `${aging.length} aging ${aging.length === 1 ? "starter" : "starters"}`, tone: "warning" });
  if (row.future_gap === true) chips.push({ key: "future", label: "Future gap", tone: "accent" });
  const slots = (row.slot_ranks ?? []).map(slotRankText).filter((t): t is string => t !== null);
  const slotLine = slots.length > 1 ? slots.join(" · ") : null;
  if (chips.length === 0 && !slotLine) return null;
  return { position, chips, slotLine };
}

export interface NeedsHeadlineChip {
  label: string;
  tone: "success" | "warning";
}

/** "No glaring needs" (green) when the model found none, else "Weakest: TE"; null with no model. */
export function needsHeadlineChip(model: NeedsModelLike | null | undefined): NeedsHeadlineChip | null {
  if (!model) return null;
  if (model.no_need === true) return { label: "No glaring needs", tone: "success" };
  const pos = (model.weakest_position ?? "").trim();
  return pos ? { label: `Weakest: ${pos}`, tone: "warning" } : null;
}

// ---- Live draft -----------------------------------------------------------------------------------------------------

/**
 * ADP movement as a Delta value: positive = the player is going EARLIER (a riser). The server's `adp_trend` is
 * `adp - previous adp`, so a falling number is a riser. Null under one pick of movement (noise) or when missing.
 */
export function adpRiserDelta(trend: number | null | undefined): number | null {
  if (!finite(trend) || Math.abs(trend) < 1) return null;
  return Math.round(-trend * 10) / 10;
}

/** The ADP verdict as a small chip: "Value" (we rank him higher than the room) / "Reach"; "aligned" and missing draw nothing. */
export function adpVerdictChip(verdict: string | null | undefined): SurfaceChip | null {
  if (verdict === "value") return { key: "adp-verdict", label: "Value", tone: "success" };
  if (verdict === "reach") return { key: "adp-verdict", label: "Reach", tone: "warning" };
  return null;
}

/** "40 drafts" / "thin sample" caption for the ADP read; null when the count is missing. */
export function adpDraftsLabel(drafts: number | null | undefined): string | null {
  if (!finite(drafts) || drafts <= 0) return null;
  return `${fmtInt(drafts)} ${drafts === 1 ? "draft" : "drafts"}`;
}

/** "Consensus #12 · WR5" from the canonical ranks (format-independent); null unless the overall rank exists. */
export function canonicalRankLabel(row: { canonical_overall_rank?: number | null; canonical_position_rank?: number | null; position?: string | null }): string | null {
  if (!finite(row.canonical_overall_rank) || row.canonical_overall_rank < 1) return null;
  const pos = (row.position ?? "").trim();
  const posRank = finite(row.canonical_position_rank) && row.canonical_position_rank >= 1 && pos ? ` · ${pos}${Math.round(row.canonical_position_rank)}` : "";
  return `Consensus #${Math.round(row.canonical_overall_rank)}${posRank}`;
}

/** "You pick 4th" from the user's draft slot; null when unknown. */
export function mySlotLabel(slot: number | null | undefined): string | null {
  return finite(slot) && slot >= 1 ? `You pick ${ordinal(Math.round(slot))}` : null;
}

/** "Starters 7,420 · Total 9,850" for a team row; null unless both exist. */
export function teamValueLine(row: { starter_value?: number | null; total_value?: number | null }): string | null {
  if (!finite(row.starter_value) || !finite(row.total_value)) return null;
  return `Starters ${fmtInt(row.starter_value)} · Total ${fmtInt(row.total_value)}`;
}

export interface AdpSignalsInput {
  adp_verdict?: string | null;
  adp_trend?: number | null;
  adp_drafts?: number | null;
  adp_est_sf_delta?: number | null;
  canonical_overall_rank?: number | null;
  canonical_position_rank?: number | null;
  position?: string | null;
}

export interface AdpSignals {
  /** "Value" / "Reach" chip (face). */
  verdict: SurfaceChip | null;
  /** Positive = ADP is rising (going earlier); a Delta value. Face. */
  riser: number | null;
  /** Expansion: the sample size, the format-independent rank and the Est. SF gap. */
  drafts: string | null;
  canonical: string | null;
  estSfDelta: number | null;
}

/** Everything a live-draft player row can say about ADP movement; null when the row has none of it. */
export function adpSignals(row: AdpSignalsInput | null | undefined): AdpSignals | null {
  if (!row) return null;
  const out: AdpSignals = {
    verdict: adpVerdictChip(row.adp_verdict),
    riser: adpRiserDelta(row.adp_trend),
    drafts: adpDraftsLabel(row.adp_drafts),
    canonical: canonicalRankLabel(row),
    estSfDelta: finite(row.adp_est_sf_delta) && Math.abs(row.adp_est_sf_delta) >= 0.1 ? row.adp_est_sf_delta : null,
  };
  return out.verdict || out.riser !== null || out.drafts || out.canonical || out.estSfDelta !== null ? out : null;
}

/** The live draft's facts on one line: "Drafting · 3 picks logged · 15 rounds · 12 teams · PPR · 1QB · Dynasty · Dynasty Score · You pick 4th". */
export function liveDraftFacts(state: {
  status: string;
  picks_made: number;
  rounds: number;
  teams: number;
  league_settings: { scoring_format?: string | null; qb_format?: string | null; league_format?: string | null };
  score_label?: string | null;
  my_slot?: number | null;
}): string {
  const status = state.status ? state.status.charAt(0).toUpperCase() + state.status.slice(1).replace(/_/g, " ") : "";
  return [
    status,
    `${state.picks_made} ${state.picks_made === 1 ? "pick" : "picks"} logged`,
    `${state.rounds} rounds`,
    `${state.teams} teams`,
    state.league_settings.scoring_format,
    state.league_settings.qb_format,
    state.league_settings.league_format,
    state.score_label,
    mySlotLabel(state.my_slot),
  ]
    .filter(Boolean)
    .join(" · ");
}
