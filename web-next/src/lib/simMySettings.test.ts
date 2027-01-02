import { describe, expect, it } from "vitest";

import { hasMySettings, mySettingsRows, mySettingsSummary, seatAwayLine, untouchableLine, type SimMySettings } from "./simMySettings";
import { simPlayerTags, simUntouchableTag, type SimGamePlayer } from "./simGame";

const ON = { on: true, by_commissioner: false };
const ALL: SimMySettings = { ai_cover: ON, ai_trades: ON, best_lineup: ON, ai_running: false };

describe("my team settings rows", () => {
  it("shows three switches, all on, none disabled by default", () => {
    const rows = mySettingsRows(ALL);
    expect(rows.map((r) => r.key)).toEqual(["ai_cover", "ai_trades", "best_lineup"]);
    expect(rows.every((r) => r.checked && !r.disabled)).toBe(true);
    expect(rows.map((r) => r.glyph)).toEqual(["helmet", "shuffle", "bench"]);
  });

  it("leaves AI trades out of a league where AI teams never trade", () => {
    expect(mySettingsRows(ALL, {}, false, false).map((r) => r.key)).toEqual(["ai_cover", "best_lineup"]);
    expect(mySettingsSummary(ALL, {}, false)).toBe("AI covers for you");
  });

  it("disables trades with a reason while cover is off, also for a flip not yet confirmed", () => {
    const off = { ...ALL, ai_cover: { on: false, by_commissioner: false } };
    expect(mySettingsRows(off)[1]).toMatchObject({ disabled: true, reason: "Needs AI runs my team when I'm away." });
    expect(mySettingsRows(ALL, { ai_cover: false })[1].disabled).toBe(true);
  });

  it("says the Commissioner turned it off and cannot be edited", () => {
    const row = mySettingsRows({ ...ALL, best_lineup: { on: false, by_commissioner: true } })[2];
    expect(row).toMatchObject({ checked: false, disabled: true });
    expect(row.reason).toContain("Commissioner");
  });

  it("reads back what the AI does, without dashes", () => {
    expect(mySettingsSummary(ALL)).toBe("AI covers for you and can trade");
    expect(mySettingsSummary(ALL, { ai_trades: false })).toBe("AI covers for you, no trades");
    expect(mySettingsSummary(ALL, { ai_cover: false, best_lineup: false })).toBe("Nobody runs your team while you are away, last lineup stays");
    for (const row of mySettingsRows(ALL)) expect(row.label + row.note).not.toMatch(/[–—]/);
  });

  it("is only drawn when the league sent it", () => {
    expect(hasMySettings(undefined)).toBe(false);
    expect(hasMySettings(ALL)).toBe(true);
  });
});

describe("untouchable players", () => {
  it("counts them in one short line", () => {
    expect(untouchableLine(ALL)).toBe("");
    expect(untouchableLine({ untouchable: ["a"] })).toBe("1 untouchable player");
    expect(untouchableLine({ untouchable: ["a", "b", "c"] })).toBe("3 untouchable players");
  });

  it("gives a marked player a chip and an unmarked one none", () => {
    expect(simUntouchableTag({ untouchable: true })).toMatchObject({ key: "untouchable", label: "Untouchable" });
    expect(simUntouchableTag({})).toBeNull();
    const tags = simPlayerTags({ id: "p1", untouchable: true } as unknown as SimGamePlayer);
    expect(tags?.map((t) => t.key)).toContain("untouchable");
  });
});

describe("the Autosub row of My team settings", () => {
  const WITH: SimMySettings = { ...ALL, autosub: ON };
  it("is the fourth row, with its own glyph, only when the league sent it", () => {
    expect(mySettingsRows(WITH).map((r) => r.key)).toEqual(["ai_cover", "ai_trades", "best_lineup", "autosub"]);
    expect(mySettingsRows(WITH)[3]).toMatchObject({ glyph: "shield", label: "Autosub when a starter does not play", checked: true, disabled: false });
    expect(mySettingsRows(ALL).map((r) => r.key)).toEqual(["ai_cover", "ai_trades", "best_lineup"]);
  });
  it("is disabled with the Commissioner wording when the league turned it off, and shows off", () => {
    const row = mySettingsRows({ ...ALL, autosub: { on: false, by_commissioner: true } })[3];
    expect(row).toMatchObject({ checked: false, disabled: true, reason: "The Commissioner turned this off for the whole league." });
  });
  it("does not need AI cover, and a flip not yet confirmed shows at once", () => {
    expect(mySettingsRows({ ...WITH, ai_cover: { on: false, by_commissioner: false } })[3].disabled).toBe(false);
    expect(mySettingsRows(WITH, { autosub: false })[3].checked).toBe(false);
  });
  it("adds subs on or off to the summary only when present", () => {
    expect(mySettingsSummary(WITH)).toBe("AI covers for you and can trade, subs on");
    expect(mySettingsSummary(WITH, { autosub: false })).toBe("AI covers for you and can trade, subs off");
    expect(mySettingsSummary(ALL)).toBe("AI covers for you and can trade");
  });
  it("still shows the card for a league with no autosub key", () => {
    expect(hasMySettings(ALL)).toBe(true);
  });
});

describe("the quiet line under This week's buttons", () => {
  it("says the lineup sets itself when that is true, and what is true when it is not", () => {
    expect(seatAwayLine(null, false)).toBe("Your lineup sets itself if you are away.");
    expect(seatAwayLine(ALL, false)).toBe("Your lineup sets itself if you are away.");
    expect(seatAwayLine({ ...ALL, best_lineup: { on: false, by_commissioner: false } }, false)).toBe("Your last lineup stays if you are away.");
    expect(seatAwayLine({ ...ALL, best_lineup: { on: false, by_commissioner: true } }, false)).toBe("Your last lineup stays if you are away.");
  });
  it("says moves are closed while they are, and nothing when an AI GM already runs the seat", () => {
    expect(seatAwayLine(ALL, true)).toBe("Moves are closed until the games are played.");
    expect(seatAwayLine(ALL, false, true)).toBe("");
    expect(seatAwayLine(ALL, true, true)).toBe("");
  });
});
