import { describe, expect, it } from "vitest";

import { TODAY_COPY, todayGainText, todayPriorityFromSwap, todayRoomTone } from "./todayHeroView";

const player = (id: string, name: string) => ({ id, name, position: "WR", team: "TM", tier: null });

describe("todayHeroView", () => {
  it("names both players as J. Surname and leads with the one coming in", () => {
    const view = todayPriorityFromSwap({ out: player("1", "Terry Runner"), replacement: player("2", "Aaron Receiver"), gain: 3.24 });
    expect(view?.title).toBe("Start A. Receiver over T. Runner");
    expect(view?.gainText).toBe("+3.2");
    expect(view?.gainLabel).toBe(TODAY_COPY.pointsThisWeek);
    expect(view?.players.map((p) => p.id)).toEqual(["2", "1"]);
  });
  it("handles an empty slot and a missing replacement", () => {
    expect(todayPriorityFromSwap({ out: null, replacement: player("2", "Aaron Receiver"), gain: null })?.title).toBe("Fill an empty slot with A. Receiver");
    expect(todayPriorityFromSwap({ out: player("1", "Terry Runner"), replacement: null, gain: 2 })).toBeNull();
    expect(todayPriorityFromSwap(null)).toBeNull();
  });
  it("only shows a positive gain", () => {
    expect(todayGainText(0)).toBeNull();
    expect(todayGainText(-1)).toBeNull();
    expect(todayGainText(null)).toBeNull();
    expect(todayGainText(11.25)).toBe("+11.3");
  });
  it("never returns red and never uses an em-dash", () => {
    expect(todayRoomTone("danger")).toBe("warning");
    expect(todayRoomTone("success")).toBe("success");
    for (const text of Object.values(TODAY_COPY)) expect(text.includes("—")).toBe(false);
  });
});
