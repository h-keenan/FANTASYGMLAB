import { describe, expect, it } from "vitest";

import {
  buildLineupFaces,
  buildStrengthTiles,
  lineupHealth,
  needActionLabel,
  summarizeGroup,
  tileTone,
  valueSplitLine,
} from "./myTeamCompact";

const p = (id: string, position: string, score: number, extra = {}) => ({ player_id: id, name: `First ${id}`, position, score, ...extra });

describe("buildStrengthTiles", () => {
  const rows = [
    { position: "TE", status: "Upgrade opportunity", tone: "warning" as const, body: "te body" },
    { position: "QB", status: "Thin", tone: "danger" as const, body: "qb body" },
    { position: "RB", status: "Strength", tone: "success" as const, body: "rb body" },
  ];
  const roster = [p("a", "QB", 10), p("b", "RB", 5), p("c", "RB", 9), p("d", "RB", 7), p("e", "RB", 1), p("f", "TE", 3)];
  const tiles = buildStrengthTiles(rows, roster);

  it("orders QB/RB/WR/TE and skips rooms without a status", () => {
    expect(tiles.map((t) => t.position)).toEqual(["QB", "RB", "TE"]);
  });
  it("never uses red: danger becomes warning", () => {
    expect(tileTone("danger")).toBe("warning");
    expect(tiles[0].tone).toBe("warning");
    expect(tiles.every((t) => (t.tone as string) !== "danger")).toBe(true);
  });
  it("shortens the status and sets the bar level", () => {
    expect(tiles[2].status).toBe("Upgrade");
    expect(tiles[1].level).toBe(4);
    expect(tiles[0].level).toBe(2);
  });
  it("stacks the best players first and counts the overflow", () => {
    expect(tiles[1].faces.map((f) => f.player_id)).toEqual(["c", "d"]);
    expect(tiles[1].extra).toBe(2);
  });
});

describe("buildLineupFaces", () => {
  it("reads slot, surname, projection and the amber flag", () => {
    const faces = buildLineupFaces([
      { ...p("1", "QB", 100), name: "Jordan Brissett", slot: "QB", lineup_points: 17.12, lineup_points_basis: "projection" },
      { ...p("2", "TE", 50), name: "Chris Loveland", slot: "FLEX", injury_label: "Q", game_started: true, ruled_out: true },
      { ...p("3", "WR", 1500), name: "Bo Jones Sr.", slot: "SUPER_FLEX", lineup_points_basis: "value" },
      { ...p("4", "RB", 5), name: "Al Out", slot: "RB", start_ineligible_reason: "Out" },
    ]);
    expect(faces[0]).toMatchObject({ slot: "QB", surname: "Brissett", figure: "17.1", flag: null });
    expect(faces[1]).toMatchObject({ slot: "FLEX", flag: "Left game" });
    expect(faces[2]).toMatchObject({ slot: "SF", surname: "Jones Sr.", figure: "1,500" });
    expect(faces[3].flag).toBe("Out");
  });
});

describe("groups and labels", () => {
  it("summarizes a group by value with a capped face stack", () => {
    const g = summarizeGroup("bench", "Bench", Array.from({ length: 8 }, (_, i) => p(String(i), "WR", i)));
    expect(g).toMatchObject({ count: 8, value: 28, extra: 3 });
    expect(g.faces[0].player_id).toBe("7");
  });
  it("lineup health counts open slots and fixable starters", () => {
    expect(lineupHealth(0, 0)).toEqual({ label: "All set", tone: "success" });
    expect(lineupHealth(1, 1)).toEqual({ label: "2 to fix", tone: "warning" });
  });
  it("labels the need action and the value split", () => {
    expect(needActionLabel("qb")).toBe("Find a QB");
    expect(needActionLabel("RB")).toBe("Find an RB");
    expect(needActionLabel(null)).toBeNull();
    expect(valueSplitLine([{ label: "Starters", percent: 60 }, { label: "Bench", percent: 40 }])).toBe("Starters 60% · Bench 40%");
  });
});
