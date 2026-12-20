/**
 * Wording for "How right our verdicts were". Pure and import-free, byte-identical on web and mobile
 * (twin file of the same name under mobile/src/lib and web-next/src/lib). Every number comes from GET /v1/public/verdict-scorecard
 * (modules/verdict_scorecard.py); this only words them and refuses to word what the sample cannot support:
 * under the minimum sample a type reads "too early", never a rate.
 */

export type ScorecardReliability = "too_early" | "early" | "solid";

export interface ScorecardRow {
  kind: string;
  label: string;
  n: number;
  right: number;
  wrong: number;
  even: number;
  hit_rate: number | null;
  reliability: ScorecardReliability;
  first_date: string | null;
  last_date: string | null;
}

export interface ScorecardOverall {
  n: number;
  right: number;
  wrong: number;
  hit_rate: number | null;
  reliability: ScorecardReliability;
  first_date: string | null;
  last_date: string | null;
}

export interface VerdictScorecard {
  ok: boolean;
  min_sample: number;
  overall: ScorecardOverall;
  types: ScorecardRow[];
}

export const SCORECARD_COPY = {
  title: "How right our verdicts were",
  methodologyIntro:
    "We grade our own past calls on real fantasy points. A few weeks after a waiver add, a start or sit call or a trade idea, we compare the side we backed with the alternative. The numbers below are every graded call so far, across all users, with no names attached.",
  caveat:
    "Calls that finished within a hair of each other count as too close to call, not as hits. A small sample is noisy, so read a rate as a trend and not a promise.",
  empty: "No graded calls yet. Results show up here a few weeks after the first calls are made.",
  loadError: "The scorecard could not load. Try again in a moment.",
  tooEarlyShort: "Too early for a rate",
} as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-10-05" -> "Oct 5, 2026" without any timezone conversion; null when not a date. */
export function shortDate(iso: string | null | undefined): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  if (!match) return null;
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${month} ${Number(match[3])}, ${match[1]}` : null;
}

/** "Graded calls from Sep 1, 2026 to Nov 1, 2026", or null when there are no dates. */
export function dateRangeLine(first: string | null, last: string | null): string | null {
  const a = shortDate(first);
  const b = shortDate(last);
  if (!a || !b) return null;
  return a === b ? `Graded calls from ${a}` : `Graded calls from ${a} to ${b}`;
}

export function percent(rate: number): string {
  return `${Math.round(rate * 100)}%`;
}

function sample(n: number): string {
  return `${n} graded`;
}

/** The one-line result for a row, e.g. "5 of 7 right (71%)" or "4 graded, too early for a rate". */
export function rowLine(row: Pick<ScorecardRow, "n" | "right" | "wrong" | "hit_rate">): string {
  if (row.n === 0) return "None graded yet";
  if (row.hit_rate === null) return `${sample(row.n)}, ${SCORECARD_COPY.tooEarlyShort.toLowerCase()}`;
  return `${row.right} of ${row.right + row.wrong} right (${percent(row.hit_rate)})`;
}

/** Collapsed summary parts: the headline rate (or the plain "too early") and the sample size. */
export function scorecardSummary(card: VerdictScorecard): string[] {
  const overall = card.overall;
  if (!overall || !overall.n) return ["No graded calls yet"];
  const head = overall.hit_rate === null ? SCORECARD_COPY.tooEarlyShort : `${percent(overall.hit_rate)} right`;
  return [head, sample(overall.n)];
}

/** Rows that have anything graded, in a stable order. */
export function visibleRows(card: VerdictScorecard): ScorecardRow[] {
  return (card.types ?? []).filter((row) => !!row && Number(row.n) > 0);
}
