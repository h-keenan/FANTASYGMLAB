import assert from "node:assert/strict";
import { describe, it } from "node:test";

// node:test has no matcher library; this is the handful of matchers the shared web test uses.
function expect(actual: unknown) {
  return {
    toBe: (e: unknown) => assert.equal(actual, e),
    toEqual: (e: unknown) => assert.deepEqual(actual, e),
    toBeNull: () => assert.equal(actual, null),
    toHaveLength: (n: number) => assert.equal((actual as unknown[]).length, n),
    toContain: (s: string) => assert.ok(String(actual).includes(s), `${String(actual)} should contain ${s}`),
    toMatch: (r: RegExp) => assert.match(String(actual), r),
    toMatchObject: (o: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(o)) assert.equal((actual as Record<string, unknown>)[k], v);
    },
  };
}

import {
  byeTile,
  defaultRange,
  formatDelta,
  last4Tile,
  nextGameTile,
  fitTileValueStep,
  playerSections,
  peakRatingTile,
  cleanTrend,
  heroSubline,
  trendHeadline,
  valueTile,
  vsTradeTile,
  workloadTile,
  primeWindowLabel,
  ppgTile,
  sliceByRange,
  trendCaption,
  trendDelta,
  usageTile,
} from "./playerPage.ts";

const day = (n: number) => new Date(Date.UTC(2026, 8, 1) + n * 86_400_000).toISOString().slice(0, 10);
const series = (days: number, start = 70) => Array.from({ length: days + 1 }, (_, i) => ({ date: day(i), rating: start + Math.floor(i / 10) }));

describe("trend ranges", () => {
  it("slices by the newest stored day and never pads", () => {
    const pts = series(100);
    expect(sliceByRange(pts, 30)).toHaveLength(31);
    expect(sliceByRange(pts, 90)).toHaveLength(91);
    expect(sliceByRange(pts, 365)).toHaveLength(101);
    expect(sliceByRange([], 30)).toEqual([]);
  });
  it("computes the first-to-last delta over the real span", () => {
    const d = trendDelta(sliceByRange(series(40), 365));
    expect(d).toMatchObject({ delta: 4, spanDays: 40, direction: "up", from: 70, to: 74 });
    expect(trendDelta([{ date: day(0), rating: 80 }])).toBeNull();
    expect(formatDelta(-3)).toBe("-3");
    expect(formatDelta(0)).toBe("0");
  });
  it("defaults to 1Y only when it shows more than 90D", () => {
    expect(defaultRange(series(40))).toBe(90);
    expect(defaultRange(series(200))).toBe(365);
  });
});

describe("trend caption (honest history)", () => {
  it("says when history starts instead of drawing one point", () => {
    const c = trendCaption([{ date: "2026-12-03", rating: 80 }], 90, "insufficient_history", "2026-12-03");
    expect(c.chart).toBe(false);
    expect(c.headline).toBeNull();
    expect(c.note).toContain("History starts Dec 3");
  });
  it("reports the real span when history is shorter than the range", () => {
    const c = trendCaption(series(20), 365, "ok");
    expect(c.chart).toBe(true);
    expect(c.headline).toBe("+2 over 20 days");
    expect(c.note).toContain("History so far covers 20 days");
  });
  it("is silent about values when storage is unavailable", () => {
    const c = trendCaption([], 90, "unavailable");
    expect(c.chart).toBe(false);
    expect(c.note).toMatch(/not available/);
  });
});

describe("stat tiles", () => {
  it("ppg tile carries the position percentile only when real", () => {
    expect(ppgTile({ value: "21.4", percentile: 96, position: "wr" })).toMatchObject({ value: "21.4", sub: "Top 4% of WRs", tone: "good" });
    expect(ppgTile({ value: "8.1", season: 2026 })?.sub).toBe("2026 season");
    expect(ppgTile({ value: null })).toBeNull();
  });
  it("usage tile needs a value", () => {
    expect(usageTile({ label: "Target share", value: "29%", percentile: 80, position: "WR" })?.sub).toBe("Top 20% of WRs");
    expect(usageTile(null)).toBeNull();
  });
  it("last four weeks never uses red and names the direction", () => {
    const up = last4Tile({ direction: "up", trend_pct: 12.4, arrow: "▲", confidence_label: "High" });
    expect(up).toMatchObject({ value: "▲ 12%", tone: "good" });
    const down = last4Tile({ direction: "down", trend_pct: -9, arrow: "▼" });
    expect(down?.tone).toBe("neutral");
    expect(down?.sub).toBe("Usage easing");
    expect(last4Tile(null)).toBeNull();
  });
  it("next game is the first unplayed week, with the bye when still ahead", () => {
    const weeks = [
      { week: 12, opponent: "KC", is_home: true, played: true, bye: false },
      { week: 13, opponent: "BAL", is_home: false, played: false, bye: false },
      { week: 14, opponent: null, is_home: null, played: false, bye: true },
    ];
    expect(nextGameTile(weeks, 14)).toMatchObject({ value: "@ BAL", sub: "Week 13 · bye week 14" });
    expect(nextGameTile([{ week: 9, opponent: null, is_home: null, played: false, bye: true }], 9)).toMatchObject({ value: "BYE" });
    expect(nextGameTile([], 9)).toBeNull();
    expect(byeTile(null)).toBeNull();
    expect(byeTile(9)?.value).toBe("Wk 9");
  });
});

describe("sections", () => {
  it("builds one-line summaries and a chip each", () => {
    const s = playerSections({ tier: "Elite", age: 26, primeLabel: "In Prime · 24-29", score: 8420, tradeScore: 8100, availabilityLabel: "Healthy" });
    expect(s.map((x) => x.id)).toEqual(["scouting", "news", "contract", "trade"]);
    expect(s[0].summary).toBe("Elite");
    expect(s[2].summary).toBe("Age 26 · In Prime · 24-29");
    // The hero owns the value and ranks: the trade row says only what the market adds (the age-curve price gap).
    expect(s[3].summary).toBe("Trade price 8,100, 320 below his value with the age curve");
    expect(s[3].chip).toBe("-320");
    expect(/8,420|overall/.test(s[3].summary + (s[3].chip ?? ""))).toBe(false);
    expect(s[1].chip).toBe("Healthy");
  });
  it("degrades to plain prompts, never invented facts", () => {
    const s = playerSections({});
    expect(s[3].chip).toBeNull();
    expect(s[2].chip).toBeNull();
  });
});

describe("prime window", () => {
  it("names the window and where he is in it", () => {
    expect(primeWindowLabel({ start_age: 24, end_age: 29, status: "in" })).toBe("In Prime · 24-29");
    expect(primeWindowLabel({ start_age: 22, end_age: 27, status: "before" })).toBe("Enters Prime · 22-27");
    expect(primeWindowLabel({ start_age: 25, end_age: 30, status: "after" })).toBe("Past Prime · 25-30");
    expect(primeWindowLabel(null)).toBeNull();
  });
});

describe("peak rating tile", () => {
  it("shows the highest stored rating and the date it was first reached, not the trend delta", () => {
    const pts = [
      { date: "2026-10-01", rating: 90 },
      { date: "2026-10-12", rating: 97 },
      { date: "2026-10-13", rating: 97 },
      { date: "2026-11-02", rating: 94 },
    ];
    const t = peakRatingTile(pts);
    expect(t).toMatchObject({ key: "peakrating", label: "Peak", value: "97", tone: "neutral" });
    expect(t?.sub).toBe("Oct 12");
  });
  it("says so when the player is at his peak now", () => {
    const t = peakRatingTile(series(100, 70));
    expect(t).toMatchObject({ value: "80", tone: "good" });
    expect(t?.sub).toMatch(/^[A-Z][a-z]{2} \d+$/);
  });
  it("is absent without two stored days", () => {
    expect(peakRatingTile([])).toBeNull();
    expect(peakRatingTile([{ date: "2026-09-01", rating: 70 }])).toBeNull();
  });
});

describe("big tile value fit", () => {
  const sizes = { display: 34, headline: 24, title: 20 };
  it("keeps short values at display and steps a long single word down the ramp, never breaking it", () => {
    expect(fitTileValueStep("9,400", 160, sizes)).toBe("display");
    expect(fitTileValueStep("Generational", 180, sizes)).toBe("headline");
    expect(fitTileValueStep("Generational", 140, sizes)).toBe("title");
    expect(fitTileValueStep("Generational", 20, sizes)).toBe("title");
  });
  it("fits by the longest word, since a value wraps only at spaces", () => {
    expect(fitTileValueStep("Rising fast", 130, sizes)).toBe("display");
  });
});

describe("data resets", () => {
  const mk = (ratings: number[]) => ratings.map((rating, i) => ({ date: day(i), rating }));
  it("pulls a one-day outlier out of the line and reports it", () => {
    const out = cleanTrend(mk([99, 99, 94, 99, 99]));
    expect(out.points.map((p) => p.rating)).toEqual([99, 99, 99, 99]);
    expect(out.resets).toEqual([{ date: day(2), kind: "blip", rating: 99 }]);
  });
  it("drops a spike at the very start of the series", () => {
    const out = cleanTrend(mk([60, 90, 90, 91, 91]));
    expect(out.points[0].rating).toBe(90);
    expect(out.resets[0]).toMatchObject({ kind: "blip", date: day(0) });
  });
  it("restarts the line after a lasting step", () => {
    const out = cleanTrend(mk([70, 71, 71, 85, 85, 86]));
    expect(out.points.map((p) => p.rating)).toEqual([85, 85, 86]);
    expect(out.resets).toEqual([{ date: day(3), kind: "step", rating: 85 }]);
  });
  it("leaves gradual movement alone", () => {
    const out = cleanTrend(mk([70, 72, 74, 76, 79, 81]));
    expect(out.points).toHaveLength(6);
    expect(out.resets).toEqual([]);
  });
  it("peak ignores a reset blip", () => {
    expect(peakRatingTile(mk([80, 99, 80, 81, 81]))?.value).toBe("81");
  });
});

describe("trend headline and strip tiles", () => {
  const d = (delta: number, from = 90) => ({ delta, spanDays: 46, from, to: from + delta, direction: delta > 0 ? ("up" as const) : delta < 0 ? ("down" as const) : ("flat" as const) });
  it("reads the real change in plain words", () => {
    expect(trendHeadline(d(0, 99), 99)).toEqual({ headline: "Holding at the top", detail: "Flat over 46 days" });
    expect(trendHeadline(d(0, 80), 80)?.headline).toBe("Holding steady");
    expect(trendHeadline(d(5), 95)).toEqual({ headline: "Rising", detail: "+5 over 46 days" });
    expect(trendHeadline(d(-4), 86)).toEqual({ headline: "Sliding", detail: "\u22124 over 46 days" });
    expect(trendHeadline(null, 80)).toBeNull();
  });
  it("builds value, trade gap and workload tiles only from real numbers", () => {
    expect(valueTile(9545)?.value).toBe("9,545");
    expect(valueTile(null)).toBeNull();
    expect(vsTradeTile(9550, 9932)).toMatchObject({ value: "+382", delta: 382, tone: "good" });
    expect(vsTradeTile(9550, 9000)).toMatchObject({ value: "\u2212550", delta: -550, tone: "neutral" });
    expect(vsTradeTile(9550, null)).toBeNull();
    expect(workloadTile("stable")).toMatchObject({ value: "Stable", tone: "neutral" });
    expect(workloadTile("rising")).toMatchObject({ tone: "good" });
    expect(workloadTile(null)).toBeNull();
  });
});

describe("hero subline", () => {
  it("joins what is known", () => {
    expect(heroSubline({ tierLabel: "Generational", yearsExp: 3, overallRank: 1 })).toBe("Generational tier \u00b7 3 NFL years \u00b7 #1 overall");
    expect(heroSubline({ yearsExp: 0 })).toBe("Rookie");
    expect(heroSubline({ yearsExp: 1 })).toBe("1 NFL year");
    expect(heroSubline({})).toBeNull();
  });
});
