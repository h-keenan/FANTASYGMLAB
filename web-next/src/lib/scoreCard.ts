// Twin file: web-next/src/lib/scoreCard.ts and mobile/src/lib/scoreCard.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The facts behind THE score card (web components/ui/ScoreCard.tsx, app components/ScoreCard.tsx): every place that draws a
// fantasy matchup (Today, the Matchup page, Fantasy Sim home, a friends league home) builds one `ScoreCardView` from here, so
// the leader rule, the win-chance clamp and the wording cannot differ from page to page. Pure: no imports, no colours
// (red is never used for losing; the card paints the leader in primary text and the other side muted).

/** Sizes in px. `steps` is smallest first: the first step whose `below` is above the screen width wins, so two three-digit scores never touch. */
export const SCORE_CARD = {
  crest: 48,
  score: 34,
  steps: [
    { below: 340, crest: 40, score: 24 },
    { below: 390, crest: 44, score: 28 },
  ],
  /** The headline on the Matchup page ("You lead by 8.6"). */
  headline: 22,
  bar: 8,
  /** The widest the card grows: past this the scores stay near their teams instead of spreading over a wide strip. */
  maxWidth: 640,
} as const;

export type ScoreLeader = "mine" | "theirs" | "even" | null;

/** What the two big scores are: the model's projection, points so far, or the finished game. */
export type ScoreBasis = "projected" | "live" | "final";

export const SCORE_BASIS_LABEL: Record<ScoreBasis, string> = { projected: "Projected", live: "Live", final: "Final" };

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** "94.8", or null for a missing score (never a made-up 0.0). */
export function scoreText(value: number | null | undefined): string | null {
  return typeof value === "number" && Number.isFinite(value) ? round1(value).toFixed(1) : null;
}

/** Who leads at one decimal (what is printed): equal scores are "even" (both primary), a missing score is null. */
export function scoreLeader(mine: number | null | undefined, theirs: number | null | undefined): ScoreLeader {
  if (typeof mine !== "number" || typeof theirs !== "number" || !Number.isFinite(mine) || !Number.isFinite(theirs)) return null;
  const diff = round1(round1(mine) - round1(theirs));
  return diff > 0 ? "mine" : diff < 0 ? "theirs" : "even";
}

/** The win-chance percent drawn on the bar: whole, 1 to 99 while a game is undecided, 0 to 100 only once it is decided. Null stays null. */
export function winBarPercent(pct: number | null | undefined, decided = false): number | null {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return null;
  const whole = Math.round(pct);
  return decided ? Math.min(100, Math.max(0, whole)) : Math.min(99, Math.max(1, whole));
}

export interface ScoreCardInput {
  /** "Week 6", top left. */
  week?: string | null;
  /** The caller's own words, top right: "Plays 8:00 PM", "Live", "Final", "Before kickoff". */
  status?: string | null;
  mineScore: number | null | undefined;
  theirsScore: number | null | undefined;
  /** 0 to 100 (or null when the model has no win chance). */
  winPercent: number | null | undefined;
  /** The game is over: the bar may read 0 or 100. */
  decided?: boolean;
  basis: ScoreBasis;
  mineName: string;
  theirsName: string;
}

export interface ScoreCardView {
  week: string | null;
  status: string | null;
  mine: string | null;
  theirs: string | null;
  leader: ScoreLeader;
  /** Whole percent for the bar and the line, null with no win chance (no bar, no number). */
  pct: number | null;
  /** "57% to win". */
  winText: string | null;
  /** "Projected", "Live" or "Final"; null when neither score exists. */
  basisLabel: string | null;
  /** One sentence for screen readers. */
  label: string;
}

export function scoreCardView(input: ScoreCardInput): ScoreCardView {
  const mine = scoreText(input.mineScore);
  const theirs = scoreText(input.theirsScore);
  const pct = winBarPercent(input.winPercent, input.decided === true);
  const basisLabel = mine != null || theirs != null ? SCORE_BASIS_LABEL[input.basis] : null;
  const winText = pct != null ? `${pct}% to win` : null;
  const label = [
    input.week,
    input.status,
    mine != null && theirs != null ? `${input.mineName} ${mine}, ${input.theirsName} ${theirs}${basisLabel ? `, ${basisLabel.toLowerCase()}` : ""}` : null,
    winText,
  ]
    .filter(Boolean)
    .join(". ");
  return { week: input.week ?? null, status: input.status ?? null, mine, theirs, leader: scoreLeader(input.mineScore, input.theirsScore), pct, winText, basisLabel, label };
}

/** Crest and score size for a screen width (points or px). */
export function scoreCardSizes(width: number): { crest: number; score: number } {
  const step = SCORE_CARD.steps.find((s) => width < s.below) ?? SCORE_CARD;
  return { crest: step.crest, score: step.score };
}

/** "You lead by 8.6", "You trail by 8.6" or "Even": the Matchup page headline, from the two scores the card shows. Null when a score is missing. */
export function leadHeadline(mine: number | null | undefined, theirs: number | null | undefined): string | null {
  const leader = scoreLeader(mine, theirs);
  if (leader == null) return null;
  if (leader === "even") return "Even";
  const margin = round1(Math.abs(round1(mine as number) - round1(theirs as number))).toFixed(1);
  return leader === "mine" ? `You lead by ${margin}` : `You trail by ${margin}`;
}
