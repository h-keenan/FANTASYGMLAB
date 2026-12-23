import { describe, expect, it } from "vitest";

import {
  PROSPECT_SORT_OPTIONS,
  lastSeasonHeroTile,
  nextPickOf,
  pickChipLabel,
  prospectListDetail,
  prospectShowingLine,
  prospectStatColumns,
  prospectStatSummary,
  seasonTables,
  topProspectsAtPick,
  whyScoreRows,
  adpHeroTile,
  advancedTiles,
  gameStatLine,
  handOffPlayerId,
  heightLabel,
  hometownLine,
  lineTiles,
  normalizeProspectProfile,
  prospectMetaLine,
  prospectWeeklySeries,
  recruitingTiles,
  roundHeroTile,
} from "./prospectProfile";

describe("prospectProfile", () => {
  it("formats size and the header line from what is on file only", () => {
    expect(heightLabel(76)).toBe(`6'4"`);
    expect(heightLabel(null)).toBeNull();
    expect(prospectMetaLine(2027, { class_year: 3, height_in: 76, weight_lb: 220, hometown: null, school_logo_url: null })).toBe(`Class of 2027 · 6'4" · 220 lb`);
    expect(prospectMetaLine(2027, null)).toBe("Class of 2027");
  });

  it("leads with the stats that matter for his position", () => {
    const line = { passing: { yds: 3000, td: 25, int: 5, cmp: 200, att: 300 }, rushing: { yds: 200, td: 3, car: 50 } };
    const qb = lineTiles(line, "QB").map((t) => t.label);
    expect(qb.slice(0, 3)).toEqual(["Pass yds", "Pass TD", "INT"]);
    expect(lineTiles(line, "QB").find((t) => t.label === "Comp %")?.value).toBe("66.7%");
    expect(lineTiles({ receiving: { rec: 61, yds: 870, td: 7 } }, "WR").map((t) => t.label)).toEqual(["Rec", "Rec yds", "Rec TD", "Yds/rec"]);
    expect(lineTiles({ rushing: { yds: 900, td: 8 }, receiving: { rec: 20, yds: 150 } }, "RB")[0].label).toBe("Rush yds");
    expect(lineTiles({}, "QB")).toEqual([]);
  });

  it("builds one game line and the weekly series, skipping games with no scoring (no invented zeros)", () => {
    expect(gameStatLine({ passing: { yds: 312, td: 3, int: 1 }, rushing: { car: 4, yds: 20 } }, "QB")).toBe("312 pass yds · 3 pass TD · 1 INT · 4 car · 20 rush yds");
    const series = prospectWeeklySeries({
      season: 2026,
      games: [
        { week: 1, opponent: "A", fantasy_points: 18.2 },
        { week: 2, opponent: "B", fantasy_points: null },
        { week: 3, opponent: "C", fantasy_points: 0 },
      ],
    });
    expect(series?.weeks.map((w) => w.week)).toEqual([1, 3]);
    expect(prospectWeeklySeries(null)).toBeNull();
    expect(prospectWeeklySeries({ season: 2026, games: [{ week: 1, opponent: null, fantasy_points: null }] })).toBeNull();
  });

  it("shows advanced metrics as PPA and usage, nothing when absent", () => {
    const tiles = advancedTiles({ season: 2026, ppa: { avg: { all: 0.42, pass: 0.5 }, total: { all: 88.04 } }, usage: { overall: 0.31, pass: 0.5 } }, "QB");
    expect(tiles.map((t) => `${t.label}=${t.value}`)).toEqual(["PPA / play=+0.42", "PPA passing=+0.50", "Total PPA=+88.0", "Usage=31%", "Pass usage=50%"]);
    expect(advancedTiles(null, "QB")).toEqual([]);
  });

  it("recruiting, hometown, ADP and round tiles never fill in what is missing", () => {
    expect(recruitingTiles({ year: 2023, stars: 5, rating: 0.9998, national_rank: 1, high_school: "Newman", city: "New Orleans", state: "LA" }).map((t) => t.value)).toEqual(["5-star", "#1", "0.9998", "2023"]);
    expect(recruitingTiles(null)).toEqual([]);
    expect(hometownLine({ year: 2023, stars: 5, rating: null, national_rank: 1, high_school: "Newman", city: "New Orleans", state: "LA" }, null)).toBe("New Orleans, LA · Newman");
    expect(adpHeroTile(null)).toEqual({ label: "Rookie ADP", value: "—", note: "No ADP yet" });
    expect(adpHeroTile({ adp: 1.4, adp_formatted: "1.04", label: "1QB ADP", source: null }).value).toBe("1.04");
    expect(roundHeroTile(null, 0).note).toBe("No projection yet");
    expect(roundHeroTile(1.6, 5).value).toBe("2");
  });

  it("hands off to the NFL card only with a Sleeper id", () => {
    expect(handOffPlayerId({ sleeper_player_id: "12345" })).toBe("12345");
    expect(handOffPlayerId({ sleeper_player_id: null })).toBeNull();
  });

  it("defaults every list in the payload", () => {
    const body = normalizeProspectProfile({ ok: true });
    expect(body.seasons).toEqual([]);
    expect(body.weekly).toBeNull();
    expect(body.advanced).toBeNull();
    expect(normalizeProspectProfile(null).ok).toBe(false);
  });
});

// --- Prospects redesign (2026-12-22) ---
const DRAFT_ROWS = [
  { position: "RB", draft_year: 2027, projected_rating: { value: 61 } },
  { position: "QB", draft_year: 2027, projected_rating: { value: 82 } },
  { position: "WR", draft_year: 2027, projected_rating: { value: 74 } },
  { position: "TE", draft_year: 2028, projected_rating: { value: 90 } },
  { position: "WR", draft_year: 2027, projected_rating: null },
];

describe("stat columns are position specific and never invent a zero", () => {
  it("holds", () => {
    expect(prospectStatColumns("QB", { season: 2026, passing: { yds: 3412, td: 28, pct: 67.1 } })).toEqual([{ label: "Pass yds", value: "3,412" }, { label: "TD", value: "28" }, { label: "Comp %", value: "67.1" }]);
    expect(prospectStatColumns("RB", { season: 2026, rushing: { yds: 1284, td: 14, car: 210 } }).map((c) => c.value)).toEqual(["1,284", "14", "6.1"]);
    expect(prospectStatColumns("TE", { season: 2026, receiving: { rec: 52, yds: 688, td: 6 } }).map((c) => c.label)).toEqual(["Rec", "Rec yds", "TD"]);
    expect(prospectStatColumns("WR", null).map((c) => c.value)).toEqual(["N/A", "N/A", "N/A"]);
    expect(prospectStatColumns("QB", { season: 2026, passing: { yds: 100, td: 1, cmp: 30, att: 50 } })[2].value).toEqual("60.0");
  });
});

describe("list detail line and sort labels", () => {
  it("holds", () => {
    expect(prospectListDetail("State U", 3, 2027)).toEqual("State U · Jr, 2027");
    expect(prospectListDetail("State U", null, null)).toEqual("State U");
    expect(prospectShowingLine(5, 907, "projected")).toEqual("Showing 5 of 907 · sorted by Projected score");
    expect(PROSPECT_SORT_OPTIONS.map((o) => o.value)).toEqual(["projected", "class", "yards", "td", "ppa", "school"]);
  });
});

describe("last-season hero tile leads with the position's key stat", () => {
  it("holds", () => {
    expect(lastSeasonHeroTile("QB", { season: 2026, passing: { yds: 3412, td: 28, pct: 67.1 } })).toEqual({ label: "Pass yds, 2026", value: "3,412", note: "28 TD · 67.1%" });
    expect(lastSeasonHeroTile("WR", { season: 2026, receiving: { rec: 74, yds: 1106, td: 11 } })).toEqual({ label: "Rec yds, 2026", value: "1,106", note: "74 rec · 11 TD" });
    expect(lastSeasonHeroTile("WR", null)).toEqual(null);
  });
});

describe("why-this-score uses the real formula weights and leaves missing inputs null", () => {
  it("holds", () => {
    expect(whyScoreRows({ value: 70, projected: true, label: "Projected", basis: "college_production", confidence: "medium", components: { production: 72, efficiency: 64, class_year: 80 }, weights: { production: 45, efficiency: 20, pedigree: 20, class_year: 15 }, formula_version: 1 }).map((r) => [r.key, r.weight, r.value])).toEqual([["production", 45, 72], ["efficiency", 20, 64], ["pedigree", 20, null], ["class_year", 15, 80]]);
    expect(whyScoreRows(null)).toEqual([]);
  });
});

describe("season tables put his own position first and skip groups he has no line in", () => {
  it("holds", () => {
    expect(seasonTables([{ season: 2025, team: "X", fantasy_points: null, passing: { yds: 2790, td: 21, int: 7, pct: 64.8 } }, { season: 2026, team: "X", fantasy_points: null, passing: { yds: 3412, td: 28, int: 8, pct: 67.1 }, rushing: { car: 74, yds: 311, td: 5 } }], "QB").map((t) => [t.title, t.rows.map((r) => r.season)])).toEqual([["Passing", ["2026", "2025"]], ["Rushing", ["2026"]]]);
    expect(seasonTables([], "WR")).toEqual([]);
  });
});

describe("Draft module: best projected first, within the class of his next pick, with honest copy", () => {
  it("holds", () => {
    expect(nextPickOf([{ season: 2028, round: 1 }, { season: 2027, round: 2 }, { season: 2027, round: 1 }])).toEqual({ season: 2027, round: 1 });
    expect(pickChipLabel({ season: 2027, round: 2 })).toEqual("Your 2027 2nd");
    expect(pickChipLabel(null)).toEqual(null);
    expect(topProspectsAtPick(DRAFT_ROWS, { season: 2027, round: 1 }, new Set(["WR"])).rows.map((r) => r.position + r.projected_rating!.value)).toEqual(["QB82", "WR74", "RB61"]);
    expect(topProspectsAtPick(DRAFT_ROWS, { season: 2027, round: 1 }, new Set(["WR"])).copy).toEqual("Best projected scores in the 2027 class. Tagged where a prospect fits a thin spot (WR).");
    expect(topProspectsAtPick(DRAFT_ROWS, { season: 2027, round: 1 }, null).copy.includes("no roster needs")).toEqual(true);
    expect(topProspectsAtPick(DRAFT_ROWS, null, null).copy.startsWith("We could not find a pick")).toEqual(true);
    expect(topProspectsAtPick(DRAFT_ROWS, null, null).rows.length).toEqual(4);
    expect(prospectStatSummary("WR", { season: 2026, receiving: { rec: 74, yds: 1106, td: 11 } })).toEqual("1,106 rec yds · 74 rec");
  });
});
