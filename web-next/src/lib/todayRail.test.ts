import { describe, expect, it } from "vitest";

import { buildTopMovesRail, RAIL_MAX_ROWS } from "./todayRail";
import { buildTodayOverview } from "./todayOverview";


const empty = buildTodayOverview({
  lineup: { known: true, swaps: [], openSlots: 0, roster: [] },
  waiver: { decision: null, bid: null, steal: null },
  trade: { idea: null, ideasLoading: false, tradeWindow: null },
  news: { items: [], nowMs: 0 },
  nextWeek: { currentWeek: 6, byes: [] },
  playoffs: { standing: null, teamRank: null },
  decisions: [],
});

describe("buildTopMovesRail", () => {
  it("is empty when nothing needs a decision, never padded", () => {
    expect(buildTopMovesRail(empty)).toEqual([]);
  });

  it("never lists the lineup move (the hero strip owns it)", () => {
    expect(buildTopMovesRail(empty).some((r) => r.key === "lineup")).toBe(false);
  });

  it("caps at four rows", () => {
    expect(RAIL_MAX_ROWS).toBe(4);
  });
});
