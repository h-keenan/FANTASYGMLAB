import { describe, expect, it } from "vitest";

import { beginnerScore, beginnerThree, beginnerThreeTitle, learnItems, learnOneThing } from "./beginnerDesk";
import type { GlanceLike } from "./desk";

const g: GlanceLike = {
  leagues: [
    { league_id: "a", league_name: "A", matchup: { status: "live", result: "winning", points: 84, opponent_points: 71.4 }, lineup: { set: true }, trade: { headline: "J. Cook for C. Lamb", partner_team_name: "x" } },
    { league_id: "b", league_name: "B", waiver: { player_id: "w", name: "B. Bowers", position: "TE", team: "LV", reason: "Fills TE." } },
  ],
};

describe("beginner desk", () => {
  it("score in plain words", () => {
    expect(beginnerScore(g)).toMatchObject({ headline: "You're winning", numbers: "84 to 71.4", tone: "positive" });
    expect(beginnerScore({ leagues: [{ league_id: "a", league_name: "A", matchup: { status: "pregame", points: null } }] })).toBeNull();
    expect(beginnerScore(null)).toBeNull();
  });
  it("three things: lineup checked when set, others open, none invented", () => {
    const t = beginnerThree(g);
    expect(t.map((x) => [x.key, x.done])).toEqual([["lineup", true], ["waiver", false], ["trade", false]]);
    expect(beginnerThreeTitle(t.length)).toBe("Your 3 things this week");
    expect(beginnerThree({ leagues: [{ league_id: "a", league_name: "A" }] })).toEqual([]);
    expect(beginnerThreeTitle(1)).toBe("Your things this week");
  });
  it("a lineup problem shows the existing wording, not done, and never says swap", () => {
    const t = beginnerThree({ leagues: [{ league_id: "a", league_name: "A", lineup: { set: false }, action: { kind: "lineup", headline: "Check Matchup: J. Chase is out", why: "w", route: "matchup", player_id: "p" } }] });
    expect(t[0]).toMatchObject({ done: false, why: "Check Matchup: J. Chase is out", route: "matchup" });
    expect(JSON.stringify(t).toLowerCase()).not.toContain("swap");
  });
  it("learn one thing comes from the glossary and rotates by day", () => {
    const items = learnItems();
    expect(items.length).toBeGreaterThan(3);
    expect(learnOneThing(0)).toEqual(items[0]);
    expect(learnOneThing(items.length + 1)).toEqual(items[1]);
    expect(learnOneThing(-1)).toEqual(items[items.length - 1]);
  });
});
