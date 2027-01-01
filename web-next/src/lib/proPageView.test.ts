import { describe, expect, it } from "vitest";

import { PAYWALL_HERO_SUB, PAYWALL_HERO_TITLE } from "./paywallCopy";
import { FALLBACK_PREMIUM_COMPARISON } from "./premiumComparison";
import { moreRowsStartOpen, PRO_PAGE_COPY, haveRows, lowerFirst, planNote, proGroups, proRowView, savingBadge } from "./proPageView";
import { RETIRED_TERMS } from "./terms";

describe("proPageView", () => {
  it("lowercases the Free line like the mockup but leaves acronyms and digits", () => {
    expect(lowerFirst("Top 4")).toBe("top 4");
    expect(lowerFirst("Priority Adds")).toBe("priority adds");
    expect(lowerFirst("FAAB only")).toBe("FAAB only");
    expect(lowerFirst("3 players")).toBe("3 players");
    expect(proRowView({ key: "k", label: "Today", free: "Top 4", pro: "Your full briefing" })).toEqual({ key: "k", title: "Today", freeLine: "Free: top 4", proText: "Your full briefing" });
  });

  it("groups the weekly decisions first and everything else the server gates after, in server order", () => {
    const groups = proGroups(FALLBACK_PREMIUM_COMPARISON);
    expect(groups.map((g) => g.key)).toEqual(["weekly", "more"]);
    expect(groups[0].rows.map((r) => r.key)).toEqual(["next_moves", "trade_hub", "waivers"]);
    expect(groups[1].rows.map((r) => r.key)).toEqual(["gm_targets", "league_pulse", "leagues"]);
    expect(haveRows(FALLBACK_PREMIUM_COMPARISON)).toHaveLength(FALLBACK_PREMIUM_COMPARISON.length);
  });

  it("never invents a row: an empty or partial server list yields only what it has", () => {
    expect(proGroups([])).toEqual([]);
    expect(proGroups([{ key: "leagues", label: "Saved leagues", free: "1 league", pro: "Unlimited" }]).map((g) => g.key)).toEqual(["more"]);
  });

  it("starts the more-with-Pro rows open while the list is short and folded when it is long", () => {
    const row = (key: string) => ({ key, label: key, free: "A", pro: "B" });
    const more = (n: number) => proGroups(Array.from({ length: n }, (_, i) => row(`x${i}`))).find((g) => g.key === "more");
    expect(moreRowsStartOpen(more(3))).toBe(true);
    expect(moreRowsStartOpen(more(4))).toBe(false);
    expect(moreRowsStartOpen(undefined)).toBe(false);
  });

  it("starts the more-with-Pro rows open while the list is short and folded when it is long", () => {
    const row = (key: string) => ({ key, label: key, free: "A", pro: "B" });
    const more = (n: number) => proGroups(Array.from({ length: n }, (_, i) => row(`x${i}`))).find((g) => g.key === "more");
    expect(moreRowsStartOpen(more(3))).toBe(true);
    expect(moreRowsStartOpen(more(4))).toBe(false);
    expect(moreRowsStartOpen(undefined)).toBe(false);
  });

  it("claims a saving only when there is one", () => {
    expect(savingBadge(50)).toBe("Save 50%");
    expect(savingBadge(null)).toBe("");
    expect(planNote(true, "$5.00")).toBe("About $5.00 a month, billed yearly");
    expect(planNote(true, null)).toBe("Cancel anytime");
    expect(planNote(false, "$5.00")).toBe("Cancel anytime");
  });

  it("stays in step with the shared paywall copy, mentions no trial, no red, no retired term", () => {
    expect(PRO_PAGE_COPY.heroTitle).toBe(PAYWALL_HERO_TITLE);
    expect(PRO_PAGE_COPY.heroSub).toBe(PAYWALL_HERO_SUB);
    const text = JSON.stringify(PRO_PAGE_COPY);
    expect(text).not.toMatch(/trial|—/i);
    for (const { pattern } of RETIRED_TERMS) expect(text).not.toMatch(pattern);
  });
});
