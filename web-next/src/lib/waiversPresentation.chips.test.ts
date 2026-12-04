import { describe, expect, it } from "vitest";

import { acquisitionView, filterByRecommendation, waiverBidPillText, waiverReasonChips, waiverReasonLine } from "./waiversPresentation";

describe("waiverReasonChips", () => {
  it("maps real catalyst and need reasons, catalysts first, capped at 2", () => {
    const chips = waiverReasonChips({
      sleeper_trending_add: true,
      faab: { reasons: ["Fills a starting WR need for you", "Usage up 40% lately", "3 teams need a WR"] },
    });
    expect(chips).toEqual(["Trending", "Usage +40%"]);
  });

  it("never invents a chip without a backing signal", () => {
    expect(waiverReasonChips({ faab: { reasons: ["Some unrelated text"] } })).toEqual([]);
    expect(waiverReasonChips({})).toEqual([]);
  });

  it("maps depth chart, role and injury cover", () => {
    expect(
      waiverReasonChips(
        { injury_replacement_fit: true, faab: { reasons: ["Moved up 2 spots on the depth chart", "Role rising"] } },
        3,
      ),
    ).toEqual(["Role rising", "Depth chart up", "Injury cover"]);
  });
});

describe("bigger upgrade chip", () => {
  it("is one short line with the lineup gain, first, and absent without the server flag", () => {
    expect(waiverReasonChips({ bigger_upgrade: true, lineup_ppw: 1.84, sleeper_trending_add: true })).toEqual([
      "Bigger than your need: +1.8 pts/wk",
      "Trending",
    ]);
    expect(waiverReasonChips({ lineup_ppw: 1.84 })).toEqual([]);
    expect(waiverReasonChips({ bigger_upgrade: true, lineup_ppw: null })).toEqual(["Bigger than your need"]);
  });
});

describe("filterByRecommendation", () => {
  it("filters by label", () => {
    const rows = [{ recommendation_label: "Add" }, { recommendation_label: "Stash" }];
    expect(filterByRecommendation(rows, "Stash")).toHaveLength(1);
    expect(filterByRecommendation(rows, "all")).toHaveLength(2);
  });
});

describe("waiverReasonLine", () => {
  it("is the top chip plus a count of the rest (chips and the usage flag)", () => {
    const line = waiverReasonLine({
      sleeper_trending_add: true,
      injury_replacement_fit: true,
      usage_flag: { label: "Role growing" },
      faab: { reasons: ["Usage up 40% lately"] },
    });
    expect(line).toEqual({ line: "Trending", more: 3 });
  });
  it("falls back to the usage flag and is empty with no signals", () => {
    expect(waiverReasonLine({ usage_flag: { label: "Role growing" } })).toEqual({ line: "Role growing", more: 0 });
    expect(waiverReasonLine({})).toEqual({ line: null, more: 0 });
  });
});

describe("acquisition states", () => {
  it("free agent: first chip, add-now action, no bid", () => {
    const fa = { acquisition: "free_agent_now", sleeper_trending_add: true, faab: { reasons: [] as string[] } };
    expect(waiverReasonChips(fa)).toEqual(["Free agent · add now", "Trending"]);
    expect(acquisitionView({ acquisition: "free_agent_now", acquisition_reason: " Instant. " })).toEqual({ kind: "free_agent", addNow: true, reason: "Instant." });
    expect(waiverBidPillText({ acquisition: "free_agent_now", faab: null })).toEqual({ primary: "No bid", secondary: "Free agent", isBid: false });
  });

  it("on waivers keeps the claim and the bid; no add-now, no free-agent chip", () => {
    const faab = { applicable: true, dollars_known: true, remaining: 80, low_bid: 4, high_bid: 7, pct_low: 5, pct_high: 9 } as never;
    expect(acquisitionView({ acquisition: "on_waivers" })).toMatchObject({ kind: "waivers", addNow: false });
    expect(waiverReasonChips({ acquisition: "on_waivers" })).toEqual([]);
    const bid = waiverBidPillText({ acquisition: "on_waivers", faab });
    expect(bid.isBid).toBe(true);
    expect(bid.primary).toContain("4");
  });

  it("locked and unknown are never an add-now action", () => {
    expect(acquisitionView({ acquisition: "locked_until_waivers", acquisition_reason: "Game started." })).toEqual({ kind: "locked", addNow: false, reason: "Game started." });
    expect(acquisitionView({ acquisition: "unknown" })).toMatchObject({ kind: "unknown", addNow: false });
    expect(waiverReasonChips({ acquisition: "unknown" })).toEqual([]);
  });

  it("an older server (no status) renders as before", () => {
    expect(acquisitionView({})).toEqual({ kind: "none", addNow: false, reason: "" });
    expect(waiverReasonChips({})).toEqual([]);
  });
});

describe("waiver chips with a named cover and a low-confidence bid", () => {
  it("a named injury cover replaces the bare 'Injury cover' reason chip", () => {
    expect(waiverReasonChips({ injury_replacement_fit: true, injury_cover_for: "Colston Loveland" }, 6)).toEqual([]);
    expect(waiverReasonChips({ injury_replacement_fit: true }, 6)).toEqual(["Injury cover"]);
  });
  it("draws a low-confidence bid wider and leaves other confidences alone", () => {
    const faab = { low_bid: 8, high_bid: 14, pct_low: 8, pct_high: 14, remaining: 100, dollars_known: true, label: "x" };
    expect(waiverBidPillText({ faab: { ...faab, data_confidence: "low" as const } }).primary).toBe("$6–$18");
    expect(waiverBidPillText({ faab: { ...faab, data_confidence: "high" as const } }).primary).toBe("$8–$14");
  });
});
