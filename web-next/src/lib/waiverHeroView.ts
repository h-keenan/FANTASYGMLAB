/**
 * Shared copy and view logic for the Waivers hero bid and its section headings. Byte-identical twin on web and
 * mobile (scripts/check_lib_twins.mjs), no imports. Sentence case everywhere, middle dots, never an em-dash.
 */

export const WAIVER_TAB_LABELS = {
  recommended: "For you",
  explore: "Explore",
  watchlist: "Watchlist",
} as const;

export const WAIVER_COPY = {
  title: "Waivers",
  heroKicker: "Best add for your roster",
  stealKicker: "Steal available now",
  suggestedBid: "Suggested bid",
  moreOnTheWire: "More on the wire",
  positionSnapshot: "Position snapshot",
  allFreeAgents: "All free agents",
  watchlist: "Your watchlist on the wire",
  reviewAdd: "Review add",
} as const;

export function waiverHeroKicker(steal: boolean | null | undefined): string {
  return steal ? WAIVER_COPY.stealKicker : WAIVER_COPY.heroKicker;
}

/** "WR · TM · Age 24": the quiet line under the player's name. */
export function waiverHeroSub(player: {
  position?: string | null;
  team?: string | null;
  age?: number | null;
}): string {
  const age = typeof player.age === "number" && player.age > 0 ? `Age ${Math.round(player.age)}` : null;
  return [player.position, player.team, age]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

/**
 * The reason for the bid, whole. The bid's own "why" wins; the fit reason is the fallback. Never shortened: the
 * screen wraps it instead of clamping it.
 */
export function waiverWhyText(player: {
  faab?: { why?: string | null } | null;
  recommendation_reason?: string | null;
}): string | null {
  const why = (player.faab?.why ?? "").trim();
  if (why) return why;
  const fit = (player.recommendation_reason ?? "").trim();
  return fit || null;
}

/** The one tag on the hero. Amber and green only, never red. */
export function waiverNeedTag(player: {
  fills_need?: boolean;
  stash_for_need?: boolean;
}): { label: string; tone: "positive" | "accent" } | null {
  if (player.fills_need) return { label: "Fills a need", tone: "positive" };
  if (player.stash_for_need) return { label: "Stash for need", tone: "accent" };
  return null;
}
