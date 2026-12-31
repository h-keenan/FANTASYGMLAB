import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { HEADER_SPORTS, headerContextFor, identitySublineFor, leagueInSport, showSportSwitcher, simInSport, sportHasLens, sportRowFor, staticChipsFor, type HeaderContext, type HeaderSportEntry } from "./headerContext.model";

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

  it("football: subline is the lens (and the team count when known), no chips, no switcher", () => {
    const ctx = headerContextFor("/dashboard/L1");
    expect(identitySublineFor(ctx, "Dynasty")).toBe("Dynasty");
    expect(identitySublineFor(ctx, "Dynasty", 12)).toBe("Dynasty, 12 teams");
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
      expect(identitySublineFor(headerContextFor("/dashboard/L1"), "Dynasty")).toBe("Football, Dynasty");
      const ctx = headerContextFor("/dashboard/L1", "fixture");
      expect(identitySublineFor(ctx, "Dynasty")).toBeNull();
      expect(sportHasLens(ctx)).toBe(false);
      expect(staticChipsFor(ctx)).toHaveLength(1);
    } finally {
      HEADER_SPORTS.pop();
    }
    expect(showSportSwitcher()).toBe(false);
  });

  it("the sport row exists only with more than one sport, and marks the chosen one (an unknown choice is football)", () => {
    expect(sportRowFor("football")).toBeNull();
    HEADER_SPORTS.push(fixture);
    try {
      expect(sportRowFor("fixture")).toEqual([{ id: "football", label: "Football", active: false }, { id: "fixture", label: "Fixture", active: true }]);
      expect(sportRowFor("curling")?.find((o) => o.active)?.id).toBe("football");
      expect(sportRowFor(null)?.find((o) => o.active)?.id).toBe("football");
      // A league saved before sports existed is football; Fantasy Sim belongs to football only.
      expect(leagueInSport(null, "football")).toBe(true);
      expect(leagueInSport("fixture", "football")).toBe(false);
      expect(leagueInSport("fixture", "fixture")).toBe(true);
      expect(simInSport("football")).toBe(true);
      expect(simInSport("fixture")).toBe(false);
    } finally {
      HEADER_SPORTS.pop();
    }
  });

  it("web and mobile copies are byte-identical", () => {
    const web = readFileSync(path.join(__dirname, "headerContext.model.ts"), "utf8");
    const app = readFileSync(path.join(__dirname, "../../../mobile/src/lib/headerContext.model.ts"), "utf8");
    expect(app).toBe(web);
  });
});
