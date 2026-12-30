import { describe, expect, it } from "vitest";

import { LANDING_COMPARE } from "./landingContent";
import { FALLBACK_PREMIUM_COMPARISON } from "./premiumComparison";

describe("landing Free vs Pro", () => {
  it("takes every limit from the shared comparison rows, so the landing cannot drift from /premium", () => {
    const shared = (key: string) => FALLBACK_PREMIUM_COMPARISON.find((r) => r.key === key)!;
    const landing = (feature: string) => LANDING_COMPARE.find((r) => r.feature === feature)!;
    expect(landing("Today briefing").free).toContain(shared("next_moves").free);
    expect(landing("Trade ideas")).toMatchObject({ free: shared("trade_hub").free, pro: shared("trade_hub").pro });
    expect(landing("Watchlist")).toMatchObject({ free: shared("gm_targets").free, pro: shared("gm_targets").pro });
    expect(landing("Saved leagues").free).toBe(shared("leagues").free);
  });

  it("keeps the numbers as they were", () => {
    expect(LANDING_COMPARE.map((r) => [r.free, r.pro])).toEqual([
      ["Top 4 moves", "Your full briefing"],
      ["First 2", "Every idea"],
      ["Priority adds", "Full board, stashes, FAAB"],
      ["3 players", "50 players"],
      ["1 league", "More leagues"],
    ]);
  });
});
