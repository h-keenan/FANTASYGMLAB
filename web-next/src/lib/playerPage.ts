/**
 * Player page models (public SEO page, web profile / quick view and the app's Player Detail).
 * Pure and import-free: the byte-identical twin is mobile/src/lib/playerPage.ts. Every string states only what the
 * stored data contains; a missing input yields no tile / no chip, never a made-up number.
 */

export const TREND_RANGES = [30, 90, 365] as const;
export type TrendRange = (typeof TREND_RANGES)[number];

export interface TrendPoint {
  date: string;
  rating: number;
}

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayNumber(iso: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS) : NaN;
}

/** "2026-10-12" -> "Oct 12" (parsed from the string, no timezone shift). */
export function monthDay(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${MONTHS[Number(m[2]) - 1] ?? ""} ${Number(m[3])}` : "";
}

/** Stored days inside the last `days` days, anchored on the newest stored day (so the answer never depends on "today"). */
export function sliceByRange(points: readonly TrendPoint[], days: number): TrendPoint[] {
  const sorted = [...points].filter((p) => Number.isFinite(dayNumber(p.date))).sort((a, b) => dayNumber(a.date) - dayNumber(b.date));
  if (sorted.length === 0) return [];
  const newest = dayNumber(sorted[sorted.length - 1].date);
  return sorted.filter((p) => newest - dayNumber(p.date) <= days);
}

export interface TrendDelta {
  delta: number;
  /** Real days between the first and last stored point in the slice (may be shorter than the range asked for). */
  spanDays: number;
  from: number;
  to: number;
  direction: "up" | "down" | "flat";
}

/** First-to-last change over the slice; null with fewer than two stored days (nothing to compare). */
export function trendDelta(points: readonly TrendPoint[]): TrendDelta | null {
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const delta = last.rating - first.rating;
  return {
    delta,
    spanDays: Math.max(1, dayNumber(last.date) - dayNumber(first.date)),
    from: first.rating,
    to: last.rating,
    direction: delta > 0 ? "up" : delta < 0 ? "down" : "flat",
  };
}

export interface TrendReset {
  date: string;
  /** blip = a one-day outlier between two steady days; step = a lasting jump (the rating basis was recalculated). */
  kind: "blip" | "step";
  /** Where to pin the marker on the chart: the neighbouring steady rating. */
  rating: number;
}

const BLIP_MIN = 4;
const STEP_MIN = 8;

/**
 * Splits the stored series into the line to draw and the data resets to annotate instead. The snapshots are a daily
 * recompute of a pool-relative 0-99 rating, so a source reset shows up as (a) a one-day outlier between two steady
 * days or (b) a lasting step. A blip is left out of the line, a step restarts the line after it (the days before sit on
 * a different basis); both come back in `resets` so the card says so rather than drawing a spike. Real, gradual
 * movement is never touched.
 */
export function cleanTrend(points: readonly TrendPoint[]): { points: TrendPoint[]; resets: TrendReset[] } {
  const sorted = [...points].filter((p) => Number.isFinite(dayNumber(p.date))).sort((a, b) => dayNumber(a.date) - dayNumber(b.date));
  const resets: TrendReset[] = [];
  const kept: TrendPoint[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i];
    const next = sorted[i + 1];
    const prev = kept[kept.length - 1];
    if (!prev && next && sorted[i + 2] && Math.abs(p.rating - next.rating) >= STEP_MIN && Math.abs(next.rating - sorted[i + 2].rating) < BLIP_MIN) {
      resets.push({ date: p.date, kind: "blip", rating: next.rating });
      continue;
    }
    if (prev && next) {
      const a = p.rating - prev.rating;
      const b = p.rating - next.rating;
      if (Math.abs(a) >= BLIP_MIN && Math.abs(b) >= BLIP_MIN && Math.sign(a) === Math.sign(b) && Math.abs(prev.rating - next.rating) < BLIP_MIN) {
        resets.push({ date: p.date, kind: "blip", rating: prev.rating });
        continue;
      }
    }
    if (prev && Math.abs(p.rating - prev.rating) >= STEP_MIN) {
      resets.push({ date: p.date, kind: "step", rating: p.rating });
      kept.length = 0;
    }
    kept.push(p);
  }
  return { points: kept, resets };
}

/** The plain-English read of one range: a headline from the real change ("Holding at the top", "Rising", "Sliding") and the detail line. */
export function trendHeadline(delta: TrendDelta | null, latest: number | null | undefined): { headline: string; detail: string } | null {
  if (!delta) return null;
  const days = `${delta.spanDays} day${delta.spanDays === 1 ? "" : "s"}`;
  const headline =
    Math.abs(delta.delta) <= 1 ? (latest != null && latest >= 95 ? "Holding at the top" : "Holding steady") : delta.delta > 0 ? "Rising" : "Sliding";
  const detail = delta.delta === 0 ? `Flat over ${days}` : `${delta.delta > 0 ? "+" : "\u2212"}${Math.abs(delta.delta)} over ${days}`;
  return { headline, detail };
}

export function formatDelta(delta: number): string {
  return delta === 0 ? "0" : delta > 0 ? `+${delta}` : `${delta}`;
}

export function rangeLabel(days: TrendRange): string {
  return days === 365 ? "1Y" : `${days}D`;
}

/** The widest range is the default once real history is long enough to differ from the next one; otherwise 90D. */
export function defaultRange(points: readonly TrendPoint[]): TrendRange {
  return sliceByRange(points, 365).length > sliceByRange(points, 90).length ? 365 : 90;
}

export interface TrendCaption {
  /** true when a chart can be drawn (two or more stored days in the range). */
  chart: boolean;
  headline: string | null;
  note: string;
}

/**
 * What the trend card says for one range. `firstDate` is the first stored day overall (shown in the honest
 * "history starts" note when there is nothing to chart yet).
 */
export function trendCaption(
  points: readonly TrendPoint[],
  days: number,
  status: string | null | undefined,
  firstDate?: string | null,
): TrendCaption {
  if (status === "unavailable") return { chart: false, headline: null, note: "Value history is not available right now." };
  const slice = sliceByRange(points, days);
  const delta = trendDelta(slice);
  if (!delta) {
    const start = monthDay(firstDate ?? points[0]?.date);
    return {
      chart: false,
      headline: null,
      note: start
        ? `History starts ${start}. The trend appears once a second daily value is stored.`
        : "History starts with the next daily value. The trend appears once two days are stored.",
    };
  }
  const covered = delta.spanDays;
  const short = covered < days * 0.8 && days > 30;
  return {
    chart: true,
    headline: `${formatDelta(delta.delta)} over ${covered} day${covered === 1 ? "" : "s"}`,
    note: `${slice.length} daily values, ${monthDay(slice[0].date)} to ${monthDay(slice[slice.length - 1].date)}${short ? `. History so far covers ${covered} days.` : "."}`,
  };
}

export type TileTone = "good" | "neutral" | "muted";

export interface PlayerTile {
  key: string;
  label: string;
  value: string;
  sub: string | null;
  tone: TileTone;
  /** A tier tile: the tier name, so the tile colours on the one-hue tier ramp and prints the gem pips (colour never carries a tier alone). */
  tier?: string | null;
  /** Direction of a usage / trend tile: drawn as a green up / slate flat / amber down glyph beside the value. */
  glyph?: "up" | "flat" | "down";
  /** A real signed gap the tile's value stands for (trade price vs value): drawn as the shared Delta, never red. */
  delta?: number | null;
}

function topPercent(percentile: number | null | undefined, position: string | null | undefined): string | null {
  if (percentile == null || !Number.isFinite(percentile)) return null;
  const top = Math.max(1, Math.min(100, Math.round(100 - percentile)));
  const pos = (position ?? "").toUpperCase();
  return `Top ${top}% of ${pos ? `${pos}s` : "players"}`;
}

/** This season's points per game with where it sits among his position. */
export function ppgTile(input: { label?: string; value: string | null | undefined; percentile?: number | null; position?: string | null; season?: number | null }): PlayerTile | null {
  if (!input.value) return null;
  const rank = topPercent(input.percentile, input.position);
  return {
    key: "ppg",
    label: input.label ?? "PPR PPG",
    value: input.value,
    sub: rank ?? (input.season ? `${input.season} season` : null),
    tone: input.percentile != null && input.percentile >= 75 ? "good" : "neutral",
  };
}

/** The one usage number that matters for his position (target / opportunity / snap share), already formatted. */
export function usageTile(input: { label: string; value: string; percentile?: number | null; position?: string | null } | null | undefined): PlayerTile | null {
  if (!input || !input.value) return null;
  return {
    key: "usage",
    label: input.label,
    value: input.value,
    sub: topPercent(input.percentile, input.position),
    tone: input.percentile != null && input.percentile >= 75 ? "good" : "neutral",
  };
}

/** Usage over his last four games against his earlier baseline (the server's own read). */
export function last4Tile(trend: { direction: "up" | "down"; trend_pct: number; arrow: string; confidence_label?: string; window?: number } | null | undefined): PlayerTile | null {
  if (!trend) return null;
  const pct = Math.abs(Math.round(trend.trend_pct));
  const words = trend.direction === "up" ? "Usage rising" : "Usage easing";
  return {
    key: "last4",
    label: "Last 4 weeks",
    value: `${trend.arrow} ${pct}%`,
    sub: `${words}${trend.confidence_label ? ` · ${trend.confidence_label.toLowerCase()}` : ""}`,
    tone: trend.direction === "up" ? "good" : "neutral",
  };
}

export interface NextGameWeek {
  week: number;
  opponent: string | null;
  is_home: boolean | null;
  played: boolean;
  bye: boolean;
}

/** The next unplayed week of his team's schedule, and his bye week when it is still ahead. */
export function nextGameTile(weeks: readonly NextGameWeek[] | null | undefined, byeWeek?: number | null): PlayerTile | null {
  const upcoming = (weeks ?? []).filter((w) => !w.played).sort((a, b) => a.week - b.week)[0];
  if (!upcoming) return null;
  const byeAhead = byeWeek != null && byeWeek > 0 && byeWeek >= upcoming.week && !upcoming.bye;
  if (upcoming.bye) {
    return { key: "next", label: "Next up", value: "BYE", sub: `Week ${upcoming.week}`, tone: "muted" };
  }
  if (!upcoming.opponent) return null;
  return {
    key: "next",
    label: "Next up",
    value: `${upcoming.is_home === false ? "@" : "vs"} ${upcoming.opponent}`,
    sub: `Week ${upcoming.week}${byeAhead ? ` · bye week ${byeWeek}` : ""}`,
    tone: "neutral",
  };
}

/** A bye-only fallback tile when there is no schedule to read the next game from. */
export function byeTile(byeWeek: number | null | undefined): PlayerTile | null {
  if (byeWeek == null || byeWeek <= 0) return null;
  return { key: "next", label: "Bye week", value: `Wk ${byeWeek}`, sub: null, tone: "neutral" };
}

export interface PlayerSectionModel {
  id: "scouting" | "news" | "contract" | "trade";
  title: string;
  /** One line shown collapsed. */
  summary: string;
  /** The value chip on the right (null = no chip). */
  chip: string | null;
  /** A real signed change the chip stands for (trade price vs value): drawn as the shared Delta. Absent = a plain chip. */
  delta?: number | null;
  /** The tier name for the scouting row's chip (ramp colour + gem pips). */
  tier?: string | null;
}

function joinBits(bits: ReadonlyArray<string | null | undefined | false>): string {
  return bits.filter((b): b is string => Boolean(b)).join(" · ");
}

/** The four compact rows (scouting read, news, contract / age curve, trade value context) with their one-line summaries. */
export function playerSections(input: {
  tier?: string | null;
  opportunityLabel?: string | null;
  decisionFit?: string | null;
  availabilityLabel?: string | null;
  age?: number | null;
  primeLabel?: string | null;
  contract?: string | null;
  score?: number | null;
  tradeScore?: number | null;
}): PlayerSectionModel[] {
  const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
  const scouting: PlayerSectionModel = {
    id: "scouting",
    title: "Scouting read",
    summary: input.decisionFit?.trim() || joinBits([input.opportunityLabel, input.tier]) || "Tier and role from the FantasyDesk model",
    chip: input.tier ?? input.opportunityLabel ?? null,
    tier: input.tier ?? null,
  };
  const news: PlayerSectionModel = {
    id: "news",
    title: "News",
    summary: input.availabilityLabel ? `Availability: ${input.availabilityLabel}` : "Latest stories and injury reports",
    chip: input.availabilityLabel ?? null,
  };
  const contract: PlayerSectionModel = {
    id: "contract",
    title: "Contract and age curve",
    summary: joinBits([input.age != null ? `Age ${input.age}` : null, input.primeLabel, input.contract]) || "Age curve for his position",
    chip: input.primeLabel ? input.primeLabel.split(" · ")[0] : input.age != null ? `Age ${input.age}` : null,
  };
  // The hero owns the dynasty value and the ranks, so this row never repeats them: it says only what the trade market adds,
  // the price after the age curve relative to the value.
  const gap = input.tradeScore != null && input.score != null ? Math.round(input.tradeScore) - Math.round(input.score) : null;
  const trade: PlayerSectionModel = {
    id: "trade",
    title: "Trade value context",
    summary:
      gap == null
        ? "How the market prices him"
        : gap === 0
          ? `Trade price ${fmt(input.tradeScore as number)}, in line with his value`
          : `Trade price ${fmt(input.tradeScore as number)}, ${fmt(Math.abs(gap))} ${gap < 0 ? "below" : "above"} his value with the age curve`,
    chip: gap == null ? null : gap === 0 ? "Even" : `${gap > 0 ? "+" : "-"}${fmt(Math.abs(gap))}`,
    delta: gap,
  };
  return [scouting, news, contract, trade];
}

/** "In Prime · 24-29" from the server's prime window (the same age curve that discounts his dynasty value). */
export function primeWindowLabel(window: { start_age?: unknown; end_age?: unknown; status?: unknown } | null | undefined): string | null {
  if (!window || typeof window.start_age !== "number" || typeof window.end_age !== "number") return null;
  const range = `${Math.round(window.start_age)}-${Math.round(window.end_age)}`;
  if (window.status === "before") return `Enters Prime · ${range}`;
  if (window.status === "after") return `Past Prime · ${range}`;
  return `In Prime · ${range}`;
}

const PEAK_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function peakDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${PEAK_MONTHS[Number(m[2]) - 1] ?? ""} ${Number(m[3])}` : "";
}

/**
 * The peak-rating tile: the highest 0-99 rating in the stored daily history and the date it was first reached (the
 * trend card above already owns the first-to-last change, so this never repeats it). Null with under two stored days:
 * no tile, no made-up number.
 */
export function peakRatingTile(points: readonly TrendPoint[] | null | undefined): PlayerTile | null {
  if (!points || points.length < 2) return null;
  const series = cleanTrend(points).points;
  if (series.length < 2) return null;
  let peak = series[0];
  for (const p of series) if (p.rating > peak.rating) peak = p;
  const latest = series[series.length - 1];
  const when = peakDate(peak.date);
  return {
    key: "peakrating",
    label: "Peak",
    value: String(peak.rating),
    sub: when,
    tone: latest.rating === peak.rating ? "good" : "neutral",
  };
}

/** The hero's one quiet line: "Generational tier · 3 NFL years · #1 overall" (each part only when known; 0 years reads Rookie). */
export function heroSubline(input: { tierLabel?: string | null; yearsExp?: number | null; overallRank?: number | null }): string | null {
  const years = input.yearsExp;
  const bits = [
    input.tierLabel ? `${input.tierLabel} tier` : null,
    years == null ? null : years === 0 ? "Rookie" : `${years} NFL ${years === 1 ? "year" : "years"}`,
    input.overallRank ? `#${input.overallRank} overall` : null,
  ].filter((b): b is string => Boolean(b));
  return bits.length ? bits.join(" \u00b7 ") : null;
}

const fmtInt = (n: number) => Math.round(n).toLocaleString("en-US");

/** His dynasty value (the big number the rank comes from). */
export function valueTile(score: number | null | undefined): PlayerTile | null {
  if (score == null || !Number.isFinite(score)) return null;
  return { key: "value", label: "Value", value: fmtInt(score), sub: null, tone: "neutral" };
}

/** Trade price against his value: a real signed gap (green when the market pays more, never red). Null without both numbers. */
export function vsTradeTile(score: number | null | undefined, tradeScore: number | null | undefined): PlayerTile | null {
  if (score == null || tradeScore == null || !Number.isFinite(score) || !Number.isFinite(tradeScore)) return null;
  const gap = Math.round(tradeScore) - Math.round(score);
  return { key: "vstrade", label: "vs trade price", value: gap === 0 ? "Even" : `${gap > 0 ? "+" : "\u2212"}${fmtInt(Math.abs(gap))}`, sub: null, tone: gap > 0 ? "good" : "neutral", delta: gap === 0 ? null : gap };
}

/** The usage direction as a one-word tile ("Stable", "Rising", "Cooling"); the word itself carries the direction (no glyph: the strip is narrow). Null when there is no signal. */
export function workloadTile(label: string | null | undefined): PlayerTile | null {
  const word = (label ?? "").trim();
  if (!word) return null;
  const lower = word.toLowerCase();
  const rising = lower === "rising" || lower === "up";
  return { key: "workload", label: "Workload", value: word[0].toUpperCase() + word.slice(1), sub: null, tone: rising ? "good" : "neutral" };
}

/** The type ramp steps a big tile value steps down through, largest first (names match the ramp tokens). */
export const TILE_VALUE_STEPS = ["display", "headline", "title"] as const;
export type TileValueStep = (typeof TILE_VALUE_STEPS)[number];

/**
 * The ramp step a big tile value should use: the largest whose longest word fits `width`. A value only wraps at spaces, so a
 * single long word ("Generational") steps down instead of breaking mid-word. `sizes` are the step font sizes (px) and `charEm`
 * the average glyph width in em. Falls back to the smallest step.
 */
export function fitTileValueStep(value: string, width: number, sizes: Record<TileValueStep, number>, charEm = 0.6): TileValueStep {
  const longest = value.split(/\s+/).reduce((m, w) => Math.max(m, w.length), 0);
  for (const step of TILE_VALUE_STEPS) {
    if (longest * sizes[step] * charEm <= width) return step;
  }
  return "title";
}
