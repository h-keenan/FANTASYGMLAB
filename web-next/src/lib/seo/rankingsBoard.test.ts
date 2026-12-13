import { describe, expect, it } from "vitest";

import type { PublicPlayer } from "@/lib/seo/publicValues";

import { ageCurveDetail, agePhrase, biggestMoves, groupTiers, metaLine, ratingChange, shortSurname, type BoardRow } from "./rankingsBoard";

const p = (over: Partial<PublicPlayer>): PublicPlayer =>
  ({ player_id: "1", name: "A B", position: "WR", team: "SEA", age: 24.6, score: 9000, tier: "Elite", position_rank: 1, overall_rank: 1, trend: null, ...over }) as PublicPlayer;
const row = (over: Partial<PublicPlayer>, weekDelta: number | null = null, rank = 1): BoardRow => ({ rank, player: p(over), slug: null, other: null, weekDelta });

describe("rankings board helpers", () => {
  it("groups consecutive rows by stored tier with the value range", () => {
    const tiers = groupTiers([row({ player_id: "1", score: 9000, tier: "Elite" }), row({ player_id: "2", score: 8500, tier: "Elite" }), row({ player_id: "3", score: 7000, tier: "Starter" })]);
    expect(tiers.map((t) => [t.number, t.label, t.min, t.max, t.rows.length])).toEqual([
      [1, "Generational", 8500, 9000, 2],
      [2, "Starter", 7000, 7000, 1],
    ]);
  });

  it("computes the week change only when stored history reaches back far enough", () => {
    const points = [
      { date: "2026-12-01", rating: 90 },
      { date: "2026-12-05", rating: 91 },
      { date: "2026-12-12", rating: 94 },
    ];
    expect(ratingChange({ points })).toBe(3); // 12-05 is the newest point at least 7 days before 12-12 (94 - 91)
    expect(ratingChange({ points: points.slice(1) })).toBe(3);
    expect(ratingChange({ points: [{ date: "2026-12-10", rating: 90 }, { date: "2026-12-12", rating: 95 }] })).toBeNull();
    expect(ratingChange(null)).toBeNull();
  });

  it("picks the biggest real movers and skips rows with no or zero change", () => {
    const moves = biggestMoves([row({ player_id: "a" }, 2, 1), row({ player_id: "b" }, -5, 2), row({ player_id: "c" }, null, 3), row({ player_id: "d" }, 0, 4), row({ player_id: "e" }, 4, 5)]);
    expect(moves.map((m) => m.player.player_id)).toEqual(["b", "e", "a"]);
  });

  it("shortens names for the movers chips", () => {
    expect(shortSurname("Amon-Ra St. Brown")).toBe("St. Brown");
    expect(shortSurname("Marvin Harrison Jr.")).toBe("Harrison");
    expect(shortSurname("Malik Nabers")).toBe("Nabers");
    expect(shortSurname("Jaxon Smith-Njigba")).toBe("JSN");
  });

  it("only states an age-curve phrase when the curve data exists", () => {
    expect(agePhrase({ age_phase: "prime" })).toBe("in his prime");
    expect(agePhrase({})).toBeNull();
    expect(metaLine(p({ age_phase: "prime" }))).toBe("SEA · 24 · in his prime");
    expect(metaLine(p({ age_phase: undefined, team: null, age: null }))).toBe("");
    expect(ageCurveDetail({ age_phase: "prime", prime_window: [24, 28.8] })).toBe("Peak through 29");
    expect(ageCurveDetail({ age_phase: "prime", prime_window: null })).toBeNull();
  });
});
