/**
 * The bridge from beginner mode to the advanced tools. Byte-identical on web (web-next/src/lib) and mobile
 * (mobile/src/lib); scripts/check_lib_twins.mjs fails CI when the two copies differ. Pure data and pure helpers, no imports.
 *
 * Two prompts, both for new_to_fantasy and beginner accounts only, and neither ever changes a setting on its own:
 *   1. "Ready for a real league?" on the practice-season home after week 3 or the end of the season. It opens the
 *      existing "Start your first league" guide (lib/firstLeagueGuide.ts); it is not a second guide.
 *   2. "Switch to the full tools?" once, after a beginner connects a real league. Accepting sets experience_level to
 *      "advanced" through the existing setter. Dismissing is remembered, so it is never asked twice.
 */

export type BridgeMilestone = "week3" | "playoffs" | "season_done";

/** The practice-season week count after which the card appears (weeks finished, so Home is on week 4 or later). */
export const BRIDGE_WEEKS_FINISHED = 3;

/** Beginner answers only. An unanswered or advanced account never sees either prompt. */
export function isBridgeAudience(level: string | null | undefined): boolean {
  return level === "new_to_fantasy" || level === "beginner";
}

/**
 * Which milestone a practice season has reached. `week` is the week still to play (Home's current week), so week 4
 * means three are finished. Playoffs mean the regular season is done. A finished season wins over week 3.
 */
export function bridgeMilestone(game: { phase?: string | null; week?: number | null } | null | undefined): BridgeMilestone | null {
  if (!game) return null;
  const phase = game.phase ?? "";
  if (phase === "complete" || phase === "offseason" || phase === "draft") return "season_done";
  if (phase === "playoffs") return "playoffs";
  if (typeof game.week === "number" && game.week > BRIDGE_WEEKS_FINISHED) return "week3";
  return null;
}

export function showsBridgeCard(level: string | null | undefined, milestone: BridgeMilestone | null): boolean {
  return isBridgeAudience(level) && milestone !== null;
}

export const BRIDGE_CARD = {
  title: "Ready for a real league?",
  summaryWeek3: "You finished 3 weeks. Join a real one when you want to.",
  summaryPlayoffs: "Your practice regular season is over and the playoffs are on. Join a real league when you want to.",
  summaryDone: "Your practice season is done. Join a real league when you want to.",
  body: "A real league is a group of friends picking real players. Our short guide walks you through setting one up on Sleeper, ESPN or Yahoo.",
  cta: "Open the guide",
} as const;

export function bridgeCardSummary(milestone: BridgeMilestone): string {
  if (milestone === "season_done") return BRIDGE_CARD.summaryDone;
  return milestone === "playoffs" ? BRIDGE_CARD.summaryPlayoffs : BRIDGE_CARD.summaryWeek3;
}

export const SWITCH_PROMPT = {
  title: "Switch to the full tools?",
  body: "You connected a real league. The full tools skip the explanations and go straight to the call. You can change this any time in Settings.",
  accept: "Switch",
  dismiss: "Not now",
} as const;

/** A connect stays "just happened" for a day; after that the offer is dropped rather than shown out of the blue. */
export const SWITCH_OFFER_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function switchOfferFresh(stamp: string | null | undefined, now: number): boolean {
  const at = Number(stamp);
  return Number.isFinite(at) && at > 0 && now - at >= 0 && now - at <= SWITCH_OFFER_MAX_AGE_MS;
}

/** Show only to a beginner, with a fresh connect, who has not already said no. */
export function showsSwitchPrompt(level: string | null | undefined, offerStamp: string | null | undefined, dismissed: boolean, now: number): boolean {
  return isBridgeAudience(level) && !dismissed && switchOfferFresh(offerStamp, now);
}

export const SWITCH_OFFER_KEY = "fgl:bridge-switch-offer";
export const SWITCH_DISMISSED_KEY = "fgl:bridge-switch-dismissed";
