import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

function expect(actual: unknown) {
  return {
    toBe: (v: unknown) => assert.equal(actual, v),
    toEqual: (v: unknown) => assert.deepEqual(actual, v),
    toBeNull: () => assert.equal(actual, null),
  };
}

import { impactTiles, scoreChips, signedScore, suggestedAction, tradeScoreOf, type HeroVerdictLike } from './tradeVerdictHero.ts';

const base: HeroVerdictLike = {
  tone: "counter",
  ui_verdict: "COUNTER",
  value_delta: 1496 - 1456,
  trade_score: -310,
  score_breakdown: { market: 1496, injury: -350, fit: -1456, total: -310 },
  lineup_model: { points: { ros_delta: -14, this_week_delta: -3.1 }, future_delta: 180, uncertainty: { sigma_points: 5 } },
};

describe("trade verdict hero", () => {
  it("uses the engine trade score, not the raw value delta", () => {
    expect(tradeScoreOf(base)).toBe(-310);
    expect(tradeScoreOf({ value_delta: 40 })).toBe(40);
  });

  it("build-up chips sum exactly to the one score", () => {
    const chips = scoreChips(base)!;
    expect(chips.map((c) => c.key)).toEqual(["market", "injury", "fit", "total"]);
    const parts = chips.filter((c) => c.key !== "total").reduce((n, c) => n + c.value, 0);
    expect(parts).toBe(chips.find((c) => c.key === "total")!.value);
    expect(parts).toBe(tradeScoreOf(base));
  });

  it("drops a breakdown that does not add up or does not match the score (no contradiction is ever drawn)", () => {
    expect(scoreChips({ ...base, score_breakdown: { market: 1496, injury: -350, fit: -1000, total: -310 } })).toBeNull();
    expect(scoreChips({ ...base, trade_score: -300 })).toBeNull();
    expect(scoreChips({ ...base, score_breakdown: null })).toBeNull();
  });

  it("omits the injury step when nobody is hurt and still sums", () => {
    const chips = scoreChips({ ...base, trade_score: 100, score_breakdown: { market: 150, injury: 0, fit: -50, total: 100 } })!;
    expect(chips.map((c) => c.key)).toEqual(["market", "fit", "total"]);
  });

  it("maps tone to Accept / Counter / Pass", () => {
    expect([suggestedAction({ tone: "accept" }), suggestedAction({ tone: "counter" }), suggestedAction({ tone: "decline" })]).toEqual(["Accept", "Counter", "Pass"]);
  });

  it("builds the three impact tiles from the lineup model", () => {
    const tiles = impactTiles(base)!;
    expect(tiles.map((t) => [t.kicker, t.text, t.caption])).toEqual([
      ["This week", "−3.1", "lineup pts"],
      ["Rest of season", "−14", "±5 lineup pts"],
      ["Future", "+180", "value"],
    ]);
    expect(impactTiles({ ...base, lineup_model: null })).toBeNull();
  });

  it("signs with a true minus", () => {
    expect(signedScore(-310)).toBe("−310");
    expect(signedScore(1496)).toBe("+1,496");
  });
});
