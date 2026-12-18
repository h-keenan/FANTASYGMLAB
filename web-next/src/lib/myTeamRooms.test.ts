import { describe, expect, it } from "vitest";

import { belowLeagueMedian, buildRoomStrength, type RoomPlayer } from "./myTeamRooms";

const p = (id: string, position: string, overall: number | null, extra: Partial<RoomPlayer> = {}): RoomPlayer => ({ player_id: id, position, overall_rating: overall, ...extra });

describe("buildRoomStrength", () => {
  const roster = [p("1", "WR", 86), p("2", "WR", 80), p("3", "WR", 74), p("4", "WR", 40), p("5", "RB", 80), p("6", "RB", 60), p("7", "QB", 70), p("8", "QB", 68), p("9", "QB", 10)];

  it("averages the top 3 of a room (top 2 for QB), not the best starter", () => {
    const bars = buildRoomStrength({ roster, starters: [] });
    expect(bars.find((b) => b.position === "WR")?.value).toBe(80);
    expect(bars.find((b) => b.position === "RB")?.value).toBe(70);
    expect(bars.find((b) => b.position === "QB")?.value).toBe(69);
    expect(bars.map((b) => b.position)).toEqual(["WR", "RB", "QB"]);
  });

  it("leaves a room out when nobody has a rating, never a zero", () => {
    const bars = buildRoomStrength({ roster: [...roster, p("10", "TE", null), p("11", "TE", 0)], starters: [] });
    expect(bars.some((b) => b.position === "TE")).toBe(false);
  });

  it("draws no median tick without a median source and uses one when given", () => {
    expect(buildRoomStrength({ roster, starters: [] })[0].median).toBeNull();
    expect(buildRoomStrength({ roster, starters: [], medians: { WR: 77 } })[0].median).toBe(77);
  });

  it("calls out at most two rooms, weakest first, from real fields", () => {
    const needs = {
      positions: [
        { position: "WR", slot_ranks: [{ rank: 11, of: 12 }] },
        { position: "RB", slot_ranks: [{ rank: 10, of: 12 }] },
        { position: "QB", slot_ranks: [{ rank: 12, of: 12 }] },
      ],
    };
    const bars = buildRoomStrength({ roster, starters: [p("7", "QB", 70, { injury_label: "Questionable" })], needs });
    expect(bars.filter((b) => b.callout).length).toBe(2);
    expect(bars.find((b) => b.position === "QB")?.callout).toBe("Starter at risk");
    expect(bars.find((b) => b.position === "RB")?.callout).toBe("Below league median");
    expect(bars.find((b) => b.position === "WR")?.callout).toBeNull();
  });
});

describe("belowLeagueMedian", () => {
  it("is false without slot ranks and for a top-half room", () => {
    expect(belowLeagueMedian(null)).toBe(false);
    expect(belowLeagueMedian([{ rank: 3, of: 12 }])).toBe(false);
    expect(belowLeagueMedian([{ rank: 6, of: 12 }])).toBe(false);
    expect(belowLeagueMedian([{ rank: 9, of: 12 }])).toBe(true);
  });
});
