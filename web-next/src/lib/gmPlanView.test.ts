import { describe, expect, it } from "vitest";

import { RETIRED_TERMS } from "./terms";
import { capList, coreCountLabel, gmPlanHeroView, GM_PLAN_VIEW_COPY, moreCountLabel, playoffLine, rosterMoreLabel, seeAllLabel, topOfLabel } from "./gmPlanView";

const base = { stance: "rebuilding" as const, deadlineWeek: null, pastDeadline: false, tradeCount: 0, oddsPct: 0, record: "6-8", needs: 0 };

describe("gmPlanView", () => {
  it("leads with waivers once the trade window is closed", () => {
    const hero = gmPlanHeroView({ ...base, pastDeadline: true });
    expect(hero.headline).toBe("Build for next year. Use waivers now, trade after the season.");
    expect(hero.sub).toBe("0% playoff odds at 6-8.");
    expect(hero.primary).toEqual({ label: "Open Waivers", target: "waivers" });
    expect(hero.chips.map((c) => c.label)).toEqual(["Rebuilding", "Trade window closed"]);
  });
  it("leads with trade ideas while the window is open and ideas exist", () => {
    const hero = gmPlanHeroView({ ...base, stance: "competing", deadlineWeek: 11, tradeCount: 2 });
    expect(hero.primary?.target).toBe("trades");
    expect(hero.sub).toContain("2 trade ideas ready.");
    expect(hero.chips[1].label).toBe("Trades close Wk 11");
  });
  it("falls back to waivers with no ideas, and asks for a stance when none is set", () => {
    expect(gmPlanHeroView({ ...base, needs: 2 }).sub).toBe("0% playoff odds at 6-8. 2 needs to address.");
    expect(gmPlanHeroView({ ...base }).primary?.target).toBe("waivers");
    const none = gmPlanHeroView({ ...base, stance: "" });
    expect(none.headline).toBe("How do you see this team?");
    expect(none.sub).toBe("You are 6-8. Your plan follows what you pick.");
    expect(none.primary).toBeNull();
    // the choices sit inline, so there is no "not set" chip, and the deadline shows once, as the one chip
    expect(none.chips).toEqual([]);
    expect(gmPlanHeroView({ ...base, stance: "", deadlineWeek: 11 }).chips.map((c) => c.label)).toEqual(["Trades close Wk 11"]);
    expect(gmPlanHeroView({ ...base, stance: "", record: null }).sub).toBe("Your plan follows what you pick.");
  });
  it("words the evidence line with whichever half exists", () => {
    expect(playoffLine(null, null)).toBe("");
    expect(playoffLine(40, null)).toBe("40% playoff odds");
    expect(playoffLine(null, "3-7")).toBe("Record 3-7");
  });
  it("caps lists at three with a See all row", () => {
    expect(capList([1, 2, 3, 4, 5])).toEqual({ head: [1, 2, 3], rest: [4, 5] });
    expect(capList([1, 2])).toEqual({ head: [1, 2], rest: [] });
    expect(topOfLabel(11)).toBe("top 3 of 11");
    expect(topOfLabel(2)).toBe("2");
    expect(seeAllLabel(11, "step", false)).toBe("See all 11 steps");
    expect(seeAllLabel(11, "step", true)).toBe("Show fewer");
    expect(moreCountLabel(11)).toBe("8 more");
    expect(coreCountLabel(1, 36)).toBe("1 of 36");
    expect(rosterMoreLabel(1)).toBe("1 more player on your roster");
  });
  it("uses no retired terms, em-dashes or red wording", () => {
    const hero = gmPlanHeroView({ ...base, pastDeadline: true, needs: 1 });
    const strings = [...Object.values(GM_PLAN_VIEW_COPY), hero.headline, hero.sub, ...hero.chips.map((c) => c.label)];
    for (const s of strings) {
      expect(s).not.toContain("—");
      for (const term of RETIRED_TERMS) expect(term.pattern.test(s)).toBe(false);
    }
    expect(hero.chips.every((c) => c.tone !== ("danger" as never))).toBe(true);
  });
});
