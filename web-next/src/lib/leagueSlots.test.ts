import { describe, expect, it } from "vitest";

import { leagueSlots, needsReplace, pickHint, pickLimit, slotsFullBody, slotsFullTitle, togglePick, type SlotLeague } from "./leagueSlots";

const row = (id: string, name: string | null, archived = false): SlotLeague => ({ league_id: id, league_name: name, archived });

describe("leagueSlots", () => {
  it("claims nothing when the plan or the count cannot be read", () => {
    expect(leagueSlots({ cap: 1, isPro: null, rows: [row("1", "A")] }).kind).toBe("unknown");
    expect(leagueSlots({ cap: 1, isPro: false, rows: null }).kind).toBe("unknown");
    expect(leagueSlots({ cap: undefined, isPro: false, rows: [] }).kind).toBe("unknown");
  });

  it("is full when the archived league uses the only spot, and names it as archived", () => {
    const slots = leagueSlots({ cap: 1, isPro: false, rows: [row("1", "Stinkus", true)] });
    expect(slots.kind).toBe("full");
    if (slots.kind !== "full") return;
    expect(slotsFullTitle(slots)).toBe("Free includes 1 league, and it is in use");
    expect(slotsFullBody(slots)).toContain("Stinkus (archived) is using it.");
    expect(slotsFullBody(slots)).toContain("archived league still uses a spot");
  });

  it("names a blank-named league", () => {
    const slots = leagueSlots({ cap: 1, isPro: false, rows: [row("1", "  ")] });
    if (slots.kind !== "full") throw new Error("full");
    expect(slotsFullBody(slots)).toContain("Unnamed league");
  });

  it("limits the pick to what is left and moves the choice on a second pick", () => {
    const open = leagueSlots({ cap: 3, isPro: true, rows: [row("1", "A")] });
    expect(pickLimit(open)).toBe(2);
    expect(pickHint(open)).toBe("Pick up to 2");
    const one = leagueSlots({ cap: 1, isPro: false, rows: [] });
    expect(pickHint(one)).toBe("Pick 1");
    expect(togglePick(["a"], "b", 1)).toEqual(["b"]);
    expect(togglePick(["a", "b"], "c", 2)).toEqual(["b", "c"]);
    expect(togglePick(["a"], "a", 1)).toEqual([]);
    expect(togglePick(["a"], "b", null)).toEqual(["a", "b"]);
  });

  it("has no hint or limit for a plan without a limit", () => {
    const pro = leagueSlots({ cap: 100000, isPro: true, rows: [row("1", "A")] });
    expect(pro.kind).toBe("open");
    expect(pickLimit(pro)).toBeNull();
    expect(pickHint(pro)).toBeNull();
  });

  it("needs a replace only for a league that is not saved yet", () => {
    const full = leagueSlots({ cap: 1, isPro: false, rows: [row("1", "A")] });
    expect(needsReplace(full, ["2"])).toBe(true);
    expect(needsReplace(full, ["1"])).toBe(false);
    expect(needsReplace({ kind: "unknown" }, ["2"])).toBe(false);
  });
});
