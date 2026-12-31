import { describe, expect, it } from "vitest";

import { hasMySettings, mySettingsRows, mySettingsSummary, untouchableLine, type SimMySettings } from "./simMySettings";
import { simPlayerTags, simUntouchableTag, type SimGamePlayer } from "./simGame";

const ON = { on: true, by_commissioner: false };
const ALL: SimMySettings = { ai_cover: ON, ai_trades: ON, best_lineup: ON, ai_running: false };

describe("my team settings rows", () => {
  it("shows three switches, all on, none disabled by default", () => {
    const rows = mySettingsRows(ALL);
    expect(rows.map((r) => r.key)).toEqual(["ai_cover", "ai_trades", "best_lineup"]);
    expect(rows.every((r) => r.checked && !r.disabled)).toBe(true);
    expect(rows.map((r) => r.glyph)).toEqual(["robot", "shuffle", "bench"]);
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
