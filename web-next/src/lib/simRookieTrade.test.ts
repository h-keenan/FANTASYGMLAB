import { describe, expect, it } from "vitest";

import { simRookieTradeTabs } from "./simRookieTrade";

describe("simRookieTradeTabs", () => {
  it("has no tab for an older save or a closed trade window", () => {
    expect(simRookieTradeTabs(undefined)).toBeNull();
    expect(simRookieTradeTabs({ open: false, offers: [] })).toBeNull();
  });
  it("adds Trade beside Draft and counts only the offers still open", () => {
    expect(simRookieTradeTabs({ open: true, offers: [] })).toEqual([{ key: "draft", label: "Draft" }, { key: "trade", label: "Trade" }]);
    const offers = [{ draft: { open: true } }, { draft: { open: false } }, { draft: null }];
    expect(simRookieTradeTabs({ open: true, offers })?.[1].label).toBe("Trade 2");
  });
});
