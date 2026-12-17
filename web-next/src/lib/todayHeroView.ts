import { shortPlayerName } from "./playerNameDisplay.ts";

/**
 * Shared copy and view logic for the Today hero (the one top priority as two player photos and one big number) and
 * the Today title and section headings. Byte-identical twin on web and mobile (scripts/check_lib_twins.mjs). Sentence
 * case everywhere, middle dots, never an em-dash. Colour rule: a gain is green, nothing here is ever red.
 */

export const TODAY_COPY = {
  title: "Today",
  topPriority: "Top priority",
  alsoToday: "Also today",
  setLineup: "Set lineup",
  pointsThisWeek: "points this week",
  stepDone: "done",
  stepOpen: "not done yet",
} as const;

/** The slice of a player the hero reads (a DecisionPlayer satisfies it). */
export interface TodayHeroPlayer {
  id: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier: string | null;
}

/** The slice of a lineup swap the hero reads (a DecisionSwap satisfies it). */
export interface TodayHeroSwapInput {
  out: TodayHeroPlayer | null;
  replacement: TodayHeroPlayer | null;
  gain: number | null;
}

export interface TodayPriorityView {
  /** "Start A. Receiver over T. Runner": both names in full ("J. Surname"), never shortened further. */
  title: string;
  /** The one big number: "+3.2", or null when the swap carries no positive gain. */
  gainText: string | null;
  gainLabel: string;
  /** The player coming in first, then the player going out. */
  players: TodayHeroPlayer[];
}

/** "+3.2" for a positive gain, null otherwise. */
export function todayGainText(gain: number | null | undefined): string | null {
  return typeof gain === "number" && Number.isFinite(gain) && gain > 0 ? `+${gain.toFixed(1)}` : null;
}

/** The hero for the best lineup swap, or null when there is no replacement to name. */
export function todayPriorityFromSwap(swap: TodayHeroSwapInput | null | undefined): TodayPriorityView | null {
  const into = swap?.replacement;
  if (!swap || !into || !into.name) return null;
  const title = swap.out
    ? `Start ${shortPlayerName(into.name)} over ${shortPlayerName(swap.out.name)}`
    : `Fill an empty slot with ${shortPlayerName(into.name)}`;
  return {
    title,
    gainText: todayGainText(swap.gain),
    gainLabel: TODAY_COPY.pointsThisWeek,
    players: swap.out ? [into, swap.out] : [into],
  };
}

/** Position room chip tone with red mapped to amber (the floor): a weak room is a caution, never a verdict in red. */
export function todayRoomTone<T extends string>(tone: T): Exclude<T, "danger"> | "warning" {
  return (tone === "danger" ? "warning" : tone) as Exclude<T, "danger"> | "warning";
}
