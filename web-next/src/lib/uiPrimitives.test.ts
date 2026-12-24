import { describe, expect, it } from "vitest";

import { continueInStats, leagueNewsRow, leagueRowSub, leagueStatusLabel, leagueStatusTone, LEAGUE_ROW_COPY } from "./leagueRowView";
import { joinSubParts, normalizeTagTone, segmentedPill, sentenceCase } from "./uiPrimitives";

describe("uiPrimitives", () => {
  it("never produces a red tag tone", () => {
    for (const tone of ["danger", "negative", "risk", "error", "critical", "red", "DANGER"]) expect(normalizeTagTone(tone)).toBe("caution");
    expect(normalizeTagTone("positive")).toBe("positive");
    expect(normalizeTagTone("accent")).toBe("accent");
    expect(normalizeTagTone("whatever")).toBe("neutral");
    expect(normalizeTagTone(undefined)).toBe("neutral");
  });

  it("sentence-cases all-caps labels but leaves badges and mixed case alone", () => {
    expect(sentenceCase("TOP ADD")).toBe("Top add");
    expect(sentenceCase("OPEN WAIVERS")).toBe("Open waivers");
    expect(sentenceCase("WR")).toBe("WR");
    expect(sentenceCase("FAAB")).toBe("Faab");
    expect(sentenceCase("A. Receiver")).toBe("A. Receiver");
    expect(sentenceCase(null)).toBe("");
  });

  it("joins sub parts with a middle dot and never an em-dash", () => {
    expect(joinSubParts(["WR", "", null, "TM", " best add "])).toBe("WR · TM · best add");
    expect(joinSubParts(["WR", "TM"])).not.toContain("—");
  });

  it("computes sliding pill geometry for equal segments", () => {
    expect(segmentedPill(2, 0)).toEqual({ widthPct: 50, offsetPct: 0 });
    expect(segmentedPill(2, 1)).toEqual({ widthPct: 50, offsetPct: 50 });
    expect(segmentedPill(4, 9).offsetPct).toBe(75);
    expect(segmentedPill(0, -1)).toEqual({ widthPct: 100, offsetPct: 0 });
  });
});

describe("leagueRowView", () => {
  it("builds Continue in stats only from facts that exist", () => {
    expect(continueInStats({ record: "4-2", rank: "3rd of 12", teamCount: 12 })).toEqual([
      { key: "record", value: "4-2", label: "Record" },
      { key: "rank", value: "3rd", label: "of 12 teams" },
    ]);
    expect(continueInStats({ record: "", rank: "" })).toEqual([]);
    expect(continueInStats({ record: "0-0", newsCount: 2, injuryCount: 1 }).map((s) => s.key)).toEqual(["record", "news"]);
  });

  it("keeps copy sentence case and free of em-dashes", () => {
    for (const text of Object.values(LEAGUE_ROW_COPY)) {
      expect(text).not.toContain("—");
      expect(text).not.toBe(text.toUpperCase());
    }
    expect(leagueRowSub(["Your team", "2-4", "", "9th of 12"])).toBe("Your team · 2-4 · 9th of 12");
  });

  it("tags playoff language positive, everything else neutral", () => {
    expect(leagueStatusTone("Playoff spot in reach")).toBe("positive");
    expect(leagueStatusTone("On the bubble")).toBe("neutral");
    expect(leagueStatusTone(null)).toBe("neutral");
    expect(leagueStatusTone("Outside playoff line")).toBe("neutral");
  });

  it("shortens the status to a one-line pill label", () => {
    expect(leagueStatusLabel("Playoff seed #3")).toBe("Playoffs");
    expect(leagueStatusLabel("On the bubble")).toBe("Bubble");
    expect(leagueStatusLabel("Outside playoff line")).toBe("Out");
    expect(leagueStatusLabel("Eliminated")).toBe("Eliminated");
    expect(leagueStatusLabel(null)).toBe("");
  });
});

describe("leagueNewsRow", () => {
  it("counts news and injuries and flags an injury", () => {
    expect(leagueNewsRow({ newsCount: 2, injuryCount: 1 })).toEqual({ title: "News", subtitle: "2 news items, 1 injured player", value: "3", hasInjury: true });
    expect(leagueNewsRow({ newsCount: 1 }).subtitle).toBe("1 news item, 0 injured players");
    expect(leagueNewsRow({}).hasInjury).toBe(false);
  });
});
