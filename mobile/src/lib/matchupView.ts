import { winChancePercent } from "./displayFormat.ts";
import { shortPlayerName } from "./playerNameDisplay.ts";

/**
 * Shared copy and view logic for the Matchup screen (compact header, hero with both teams and the win-chance bar, the one
 * best swap as Start / Sit photo rows). Byte-identical twin on web and mobile (scripts/check_lib_twins.mjs). Sentence case,
 * middle dots, never an em-dash. Colour rule: a gain is green, a bench player is amber, the opponent side is neutral grey,
 * nothing here is ever red. Every field comes from MatchupResponse; nothing is invented.
 */

export const MATCHUP_COPY = {
  title: "Matchup",
  compare: "Compare",
  moves: "Moves",
  teams: "Teams",
  bestSwap: "Best swap",
  allMoves: "All moves",
  planSwap: "Plan this swap",
  range: "Range",
  hideRange: "Hide range",
  start: "Start",
  sit: "Sit",
  gainLabel: "Proj pts",
  locked: "Locked",
  noProjection: "No projection yet",
  notProjected: "Not projected yet",
  projected: "Projected",
  live: "Live",
  you: "Your team",
} as const;

export type MatchupTab = "compare" | "moves" | "teams";

/** "Week 14", or null when the league has no current week. */
export function matchupWeekTag(week: number | null | undefined): string | null {
  return typeof week === "number" && Number.isFinite(week) && week > 0 ? `Week ${week}` : null;
}

/** The small state tag on the hero: "Before kickoff", "Live", "Between games", "Final". */
export function matchupStateTag(gameState: string | null | undefined): string {
  switch (gameState) {
    case "live":
      return "Live";
    case "between_games":
      return "Between games";
    case "final":
      return "Final";
    default:
      return "Before kickoff";
  }
}

export interface MatchupPlayerLike {
  player_id: string | null;
  name: string | null;
  position: string | null;
  team: string | null;
  tier: string | null;
  points: number | null;
  injury_label?: string | null;
}

export interface MatchupMoveLike {
  slot: string;
  start: MatchupPlayerLike;
  over: MatchupPlayerLike | null;
  over_reason: "bye_week" | "ruled_out" | "empty_slot" | null;
  start_note?: string | null;
  gain: number | null;
  locked: boolean;
  range?: unknown;
}

export interface MatchupHeroInput {
  myProjected: number | null;
  opponentProjected: number | null;
  /** 0 to 1, or null when win probability is not available. */
  winProbability: number | null;
  gameState: string | null | undefined;
  /** The gain of the best swap, when there is one. */
  bestGain: number | null;
}

export interface MatchupHeroView {
  /** "Win chance 62%", or null when the odds are not available. */
  winChance: string | null;
  /** 0 to 100, the filled part of the bar; null with no odds. */
  barPercent: number | null;
  stateTag: string;
  myProjected: string | null;
  opponentProjected: string | null;
  /** One sentence: "You lead by 4.6 projected points. One swap adds 6.3." */
  summary: string;
  /** The page title, the first part of the sentence: "You lead by 4.6", "You trail by 4.6", "Even". */
  headline: string;
  /** The rest, on its own line under the headline: "One swap adds 6.3 projected points."; null when there is nothing more to say. */
  detail: string | null;
}

function oneDecimal(value: number): string {
  return (Math.round(value * 10) / 10).toFixed(1);
}

export function matchupHeroView(input: MatchupHeroInput): MatchupHeroView {
  const { myProjected, opponentProjected, winProbability, gameState, bestGain } = input;
  const hasOdds = typeof winProbability === "number" && Number.isFinite(winProbability);
  const percent = hasOdds ? winChancePercent(winProbability as number, gameState === "final") : null;
  let lead = "";
  let headline = "";
  const hasGain = typeof bestGain === "number" && bestGain > 0;
  if (myProjected != null && opponentProjected != null) {
    const margin = Math.round((myProjected - opponentProjected) * 10) / 10;
    if (margin > 0) {
      lead = `You lead by ${oneDecimal(margin)} projected points.`;
      headline = `You lead by ${oneDecimal(margin)}`;
    } else if (margin < 0) {
      lead = `You trail by ${oneDecimal(Math.abs(margin))} projected points.`;
      headline = `You trail by ${oneDecimal(Math.abs(margin))}`;
    } else {
      lead = "You are projected even.";
      headline = "Even";
    }
  } else {
    lead = "Projections for both lineups are not ready yet.";
    headline = "Projections are not ready yet";
  }
  const swap = hasGain ? ` One swap adds ${oneDecimal(bestGain as number)}.` : "";
  const hasProjections = myProjected != null && opponentProjected != null;
  const detail = hasGain ? (hasProjections && headline !== "Even" ? `One swap adds ${oneDecimal(bestGain as number)} projected points.` : `One swap adds ${oneDecimal(bestGain as number)}.`) : headline === "Even" ? "You are projected even." : null;
  return {
    winChance: percent != null ? `Win chance ${percent}%` : null,
    barPercent: percent,
    stateTag: matchupStateTag(gameState),
    myProjected: myProjected != null ? oneDecimal(myProjected) : null,
    opponentProjected: opponentProjected != null ? oneDecimal(opponentProjected) : null,
    summary: lead + swap,
    headline,
    detail,
  };
}

/** The best swap: the unlocked move with the largest positive gain, or null. */
export function bestSwapOf<T extends MatchupMoveLike>(moves: readonly T[] | null | undefined): T | null {
  let best: T | null = null;
  for (const move of moves ?? []) {
    if (move.locked || move.gain == null || move.gain <= 0) continue;
    if (!best || (move.gain as number) > (best.gain as number)) best = move;
  }
  return best;
}

function playerLine(player: MatchupPlayerLike, extra: string | null): string {
  return [player.position, player.team, extra].filter(Boolean).join(" · ");
}

/** The full reason sentence for a swap (never clamped): why the bench player comes out. */
export function matchupSwapReason(move: MatchupMoveLike): string {
  const into = move.start.name ? shortPlayerName(move.start.name) : "This player";
  const projection = move.start.points != null ? ` (projected ${oneDecimal(move.start.points)})` : "";
  if (!move.over) return `This slot is empty, so ${into}${projection} fills it.`;
  const out = move.over.name ? shortPlayerName(move.over.name) : "The current starter";
  if (move.over_reason === "bye_week") return `${out} is on a bye, so this slot scores nothing this week.`;
  if (move.over_reason === "ruled_out") {
    const status = move.over.injury_label ? ` (${move.over.injury_label})` : "";
    return `${out} is ruled out${status}, so this slot scores nothing this week.`;
  }
  const outPoints = move.over.points != null ? `projected ${oneDecimal(move.over.points)}` : "has no projection";
  return `${into}${projection} is the better play this week, while ${out} ${outPoints}.`;
}

export interface MatchupSwapView {
  slot: string;
  /** "Start over bench" style quiet line next to the slot tag. */
  headline: string;
  gainText: string | null;
  gainLabel: string;
  start: { player: MatchupPlayerLike; title: string; sub: string };
  sit: { player: MatchupPlayerLike; title: string; sub: string } | null;
  reason: string;
  locked: boolean;
}

export function matchupSwapView(move: MatchupMoveLike, slotLabel: string): MatchupSwapView {
  const startNote = move.start.points == null ? move.start_note || MATCHUP_COPY.noProjection : null;
  const startExtra = move.start.points != null ? `Proj ${oneDecimal(move.start.points)}` : startNote;
  const overExtra = !move.over
    ? null
    : move.over_reason === "bye_week"
      ? "Bye week"
      : move.over_reason === "ruled_out"
        ? move.over.injury_label || "Ruled out"
        : move.over.points != null
          ? `Proj ${oneDecimal(move.over.points)}`
          : MATCHUP_COPY.noProjection;
  return {
    slot: slotLabel,
    headline: move.over ? "Start over bench" : "Fill an empty slot",
    gainText: move.gain != null && move.gain > 0 ? `+${oneDecimal(move.gain)}` : null,
    gainLabel: move.locked ? MATCHUP_COPY.locked : MATCHUP_COPY.gainLabel,
    start: { player: move.start, title: shortPlayerName(move.start.name ?? "Player"), sub: playerLine(move.start, startExtra) },
    sit: move.over ? { player: move.over, title: shortPlayerName(move.over.name ?? "Player"), sub: playerLine(move.over, overExtra) } : null,
    reason: matchupSwapReason(move),
    locked: move.locked,
  };
}

/** Whose lineup the comparison shows: a choice inside the lineup section, not a second row of tabs. */
export const LINEUP_VIEW_OPTIONS: readonly { value: "suggested" | "actual"; label: string }[] = [
  { value: "suggested", label: "Suggested lineup" },
  { value: "actual", label: "Actual lineup" },
];

/**
 * Which lineup the Matchup table shows: the person's own pick when they made one, otherwise the real lineup once games have
 * started (the page can stay open through kickoff) and the suggested one before. A pick is never overridden by a kickoff.
 */
export function resolveLineupView(choice: "suggested" | "actual" | null, hasLiveData: boolean): "suggested" | "actual" {
  return choice ?? (hasLiveData ? "actual" : "suggested");
}
