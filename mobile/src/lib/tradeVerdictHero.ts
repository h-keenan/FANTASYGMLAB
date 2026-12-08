/**
 * The Trade Analyzer's verdict hero, as data: ONE number (the engine's trade score), the chips that build it up, the
 * suggested action and the three impact tiles. Pure; mobile twin: src/lib/tradeVerdictHero.ts.
 *
 * The score is `trade_score` (the number the band, confidence, risk text and counters were all decided from), falling back
 * to `value_delta` on servers that predate it. The chips come from the server's `score_breakdown` (Market + Injury +
 * Roster fit = total, modules/trade_analyzer_fit.py `build_score_breakdown`); the client never computes the remainder, and a
 * breakdown that does not add up to the score is dropped rather than shown.
 */

export interface HeroVerdictLike {
  tone: string;
  ui_verdict: string;
  value_summary?: string;
  value_delta: number;
  trade_score?: number;
  rationale?: string;
  counter_guidance?: string;
  confidence?: string;
  confidence_pct?: number | null;
  score_breakdown?: { market: number; injury: number; fit: number; total: number } | null;
  lineup_model?: {
    points: { ros_delta: number; this_week_delta: number };
    future_delta: number;
    uncertainty?: { sigma_points?: number } | null;
    weeks?: { first: number; last: number };
    worst_position?: string | null;
    positions?: Record<string, { per_week_delta?: number } | undefined>;
  } | null;
}

export function tradeScoreOf(v: Pick<HeroVerdictLike, "trade_score" | "value_delta">): number {
  return typeof v.trade_score === "number" && Number.isFinite(v.trade_score) ? v.trade_score : v.value_delta;
}

export type ScoreChipKey = "market" | "injury" | "fit" | "total";
export interface ScoreChip {
  key: ScoreChipKey;
  label: string;
  value: number;
}

/** Market, Injury, Roster fit, then the total; null when the server sent no breakdown or one that does not sum to the score. */
export function scoreChips(v: HeroVerdictLike): ScoreChip[] | null {
  const b = v.score_breakdown;
  if (!b) return null;
  const parts = [b.market, b.injury, b.fit, b.total];
  if (!parts.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  if (b.market + b.injury + b.fit !== b.total || b.total !== tradeScoreOf(v)) return null;
  const chips: ScoreChip[] = [{ key: "market", label: "Market", value: b.market }];
  // A package with nobody hurt has no injury step to show.
  if (b.injury !== 0) chips.push({ key: "injury", label: "Injury", value: b.injury });
  chips.push({ key: "fit", label: "Roster fit", value: b.fit }, { key: "total", label: "=", value: b.total });
  return chips;
}

/** "+1,496" / "-310" with a true minus sign; "0" for zero. */
export function signedScore(n: number): string {
  const r = Math.round(n);
  if (r === 0) return "0";
  return `${r > 0 ? "+" : "−"}${Math.abs(r).toLocaleString("en-US")}`;
}

export type SuggestedAction = "Accept" | "Counter" | "Pass" | "Your call";
const ACTION: Record<string, SuggestedAction> = { accept: "Accept", counter: "Counter", decline: "Pass", fair: "Your call" };

export function suggestedAction(v: Pick<HeroVerdictLike, "tone">): SuggestedAction {
  return ACTION[v.tone] ?? "Your call";
}

export interface ImpactTile {
  key: "week" | "ros" | "future";
  kicker: string;
  value: number;
  text: string;
  caption: string;
}

function pts(n: number): string {
  const r = Math.abs(n) < 10 ? Math.round(n * 10) / 10 : Math.round(n);
  return r === 0 ? "0" : `${r > 0 ? "+" : "−"}${Math.abs(r)}`;
}

/** This week, Rest of season (with its spread), Future (market value); null without the in-season lineup model. */
export function impactTiles(v: HeroVerdictLike): ImpactTile[] | null {
  const m = v.lineup_model;
  if (!m) return null;
  const sigma = m.uncertainty?.sigma_points;
  const sigmaText = typeof sigma === "number" && Number.isFinite(sigma) && sigma > 0 ? `±${sigma >= 1 ? Math.round(sigma) : sigma.toFixed(1)} lineup pts` : "lineup pts";
  return [
    { key: "week", kicker: "This week", value: m.points.this_week_delta, text: pts(m.points.this_week_delta), caption: "lineup pts" },
    { key: "ros", kicker: "Rest of season", value: m.points.ros_delta, text: pts(m.points.ros_delta), caption: sigmaText },
    { key: "future", kicker: "Future", value: m.future_delta, text: signedScore(m.future_delta), caption: "value" },
  ];
}
