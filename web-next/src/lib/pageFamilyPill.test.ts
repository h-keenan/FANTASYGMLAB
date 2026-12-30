import { describe, expect, it } from "vitest";

import { familyPillContext, routeFamilyPillContext } from "./pageFamilyPill";

describe("pageFamilyPill", () => {
  it("derives the family context from the route alone (no page needed)", () => {
    const c = routeFamilyPillContext("/trade-finder/9", "9", "My League");
    expect(c?.id).toBe("family:trades");
    expect(c?.activeKey).toBe("trade_finder");
    expect(c?.tabs.map((t) => t.label)).toEqual(["Ideas", "Finder", "Grade a trade", "History"]);
    expect(c?.primary).toBeUndefined(); // no lone glyph chip: the Analyzer is already a tab
    expect(c?.tabs.find((t) => t.key === "trade_analyzer")?.href).toBe("/trade-analyzer/9?name=My%20League");
    expect(routeFamilyPillContext("/games/9", "9", "L")?.activeKey).toBe("games");
    expect(routeFamilyPillContext("/waivers/9", "9", "L")?.id).toBe("family:team");
  });
  it("is null outside the families or without a league", () => {
    expect(routeFamilyPillContext("/dashboard/9", "9", "L")).toBeNull();
    expect(routeFamilyPillContext("/trade-hub/9", null, "")).toBeNull();
  });
  it("keeps Trade History account-wide with the league as a query", () => {
    expect(familyPillContext("trades", "trade_history", "9", "L").tabs.find((t) => t.key === "trade_history")?.href).toBe("/trade-history?league=9&name=L");
    expect(routeFamilyPillContext("/trade-history", "9", "L")?.activeKey).toBe("trade_history");
  });
  it("never offers Ideas or Finder for an imported league, and still offers them for Sleeper", () => {
    const imported = familyPillContext("trades", "trade_analyzer", "espn:1:2026", "L");
    expect(imported.tabs.map((t) => t.key)).toEqual(["trade_analyzer", "trade_history"]);
    expect(imported.activeKey).toBe("trade_analyzer");
    expect(familyPillContext("trades", "trade_hub", "123", "L").tabs.map((t) => t.key)).toEqual(["trade_hub", "trade_finder", "trade_analyzer", "trade_history"]);
    // Other families are untouched.
    expect(familyPillContext("team", "roster", "espn:1:2026", "L").tabs).toHaveLength(4);
  });
  it("a deep link to a hidden tab still lights a tab that exists", () => {
    expect(routeFamilyPillContext("/trade-hub/espn:1:2026", "espn:1:2026", "L")?.activeKey).toBe("trade_analyzer");
  });
});
