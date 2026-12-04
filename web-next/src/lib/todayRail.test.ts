import { describe, expect, it } from "vitest";

import { buildTopMovesRail, RAIL_MAX_ROWS } from "./todayRail";
import { buildTodayOverview } from "./todayOverview";
import type { DecisionSwap } from "./decisionQueue";

const player = (id: string, name: string) => ({ id, name, position: "RB", team: null, tier: null, injuryStatus: null, note: null, stat: null });
const swap: DecisionSwap = { key: "s", out: player("1", "Out Guy"), status: "Questionable", reason: "Usage is falling.", tone: "warning", replacement: player("2", "In Guy"), gain: 4.2 };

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
    expect(buildTopMovesRail(empty, null)).toEqual([]);
  });

  it("leads with the best lineup move as a face row with Set lineup", () => {
    const rows = buildTopMovesRail(empty, { text: "Start Guy over Guy (+4.2)", swap });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: "lineup", kicker: "Lineup", player: { name: "In Guy" }, action: { label: "Set lineup", target: "matchup" } });
  });

  it("caps at four rows", () => {
    expect(RAIL_MAX_ROWS).toBe(4);
  });
});
