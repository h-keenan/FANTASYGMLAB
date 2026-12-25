import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { HEADER_SPORTS, headerContextFor, identitySublineFor, showSportSwitcher, sportHasLens, staticChipsFor, type HeaderContext, type HeaderSportEntry } from "./headerContext.model";

const fixture: HeaderSportEntry = {
  id: "fixture",
  label: "Fixture",
  hasData: true,
  hasLens: false,
  identitySubline: () => null,
  staticChips: () => [{ key: "f", text: "Fixture chip" }],
};

describe("headerContext.model", () => {
  it("mode comes from the route; a missing or unknown sport is football", () => {
    expect(headerContextFor("/dashboard/L1")).toEqual({ sport: "football", mode: "league" });
    expect(headerContextFor("/gm-game/G1", null)).toEqual({ sport: "football", mode: "sim" });
    expect(headerContextFor("/premium", undefined).mode).toBe("none");
    expect(headerContextFor("/dashboard/L1", "curling").sport).toBe("football");
  });

  it("football: subline stays 'Dynasty lens', no chips, no switcher", () => {
    const ctx = headerContextFor("/dashboard/L1");
    expect(identitySublineFor(ctx, "Dynasty")).toBe("Dynasty lens");
    expect(staticChipsFor(ctx)).toEqual([]);
    expect(sportHasLens(ctx)).toBe(true);
    expect(showSportSwitcher()).toBe(false);
  });

  it("a sport with no registry entry has no chips, subline or lens", () => {
    const ctx = { sport: "ghost", mode: "league" } as unknown as HeaderContext;
    expect(staticChipsFor(ctx)).toEqual([]);
    expect(identitySublineFor(ctx, "Dynasty")).toBeNull();
    expect(sportHasLens(ctx)).toBe(false);
  });

  it("a second sport turns the switcher on, names the sport in the subline and omits a missing lens", () => {
    HEADER_SPORTS.push(fixture);
    try {
      expect(showSportSwitcher()).toBe(true);
      expect(identitySublineFor(headerContextFor("/dashboard/L1"), "Dynasty")).toBe("Football · Dynasty lens");
      const ctx = headerContextFor("/dashboard/L1", "fixture");
      expect(identitySublineFor(ctx, "Dynasty")).toBeNull();
      expect(sportHasLens(ctx)).toBe(false);
      expect(staticChipsFor(ctx)).toHaveLength(1);
    } finally {
      HEADER_SPORTS.pop();
    }
    expect(showSportSwitcher()).toBe(false);
  });

  it("web and mobile copies are byte-identical", () => {
    const web = readFileSync(path.join(__dirname, "headerContext.model.ts"), "utf8");
    const app = readFileSync(path.join(__dirname, "../../../mobile/src/lib/headerContext.model.ts"), "utf8");
    expect(app).toBe(web);
  });
});
