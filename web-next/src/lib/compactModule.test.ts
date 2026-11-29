import { describe, expect, it } from "vitest";

import { compactAriaLabel, compactCount, compactParts, compactSummaryText, MODULE_ICON_RULES, moduleIconFor, noticeDismissMs } from "./compactModule";
import { TAB_ICONS } from "./tabIcons";

describe("compactModule", () => {
  it("drops empty parts and caps the line", () => {
    const parts = compactParts([{ key: "a", text: "R1 P2" }, null, false, "", { key: "b", text: "  " }, { key: "c", text: "need RB/WR" }]);
    expect(parts.map((p) => p.key)).toEqual(["a", "c"]);
    expect(compactParts(Array.from({ length: 9 }, (_, i) => ({ key: `k${i}`, text: `t${i}` }))).length).toBe(6);
  });
  it("reads as a dense summary and names the control", () => {
    const parts = compactParts([{ key: "a", text: "R1 P2" }, { key: "b", text: "You pick now" }, { key: "c", text: "need RB/WR" }]);
    expect(compactSummaryText(parts)).toBe("R1 P2 · You pick now · need RB/WR");
    expect(compactAriaLabel("Draft clock", parts, false)).toBe("Draft clock: R1 P2 · You pick now · need RB/WR. Expand");
    expect(compactAriaLabel("Draft clock", [], true)).toBe("Draft clock. Collapse");
  });
  it("counts in words", () => {
    expect(compactCount(0, "offer")).toBe("No offers");
    expect(compactCount(1, "offer")).toBe("1 offer");
    expect(compactCount(3, "move")).toBe("3 moves");
  });
  it("auto-dismiss rule: confirmations go in seconds, warnings later, errors never", () => {
    expect(noticeDismissMs("success")).toBe(4000);
    expect(noticeDismissMs("warning")).toBeGreaterThan(4000);
    expect(noticeDismissMs("danger")).toBeNull();
  });
});

describe("moduleIconFor", () => {
  it("every icon a keyword rule can return is a real registry icon (and the default too)", () => {
    for (const [, icon] of MODULE_ICON_RULES) expect(Object.keys(TAB_ICONS), icon).toContain(icon);
    expect(Object.keys(TAB_ICONS)).toContain(moduleIconFor("nothing.matches"));
  });
  it("picks the icon from the id first, then the title", () => {
    expect(moduleIconFor("team.roster.bench")).toBe("bench");
    expect(moduleIconFor("team.roster.ir")).toBe("injury");
    expect(moduleIconFor("team.roster.taxi")).toBe("taxi");
    expect(moduleIconFor("matchup.insights")).toBe("insights");
    expect(moduleIconFor("x.y", "Win odds")).toBe("odds");
  });
});
