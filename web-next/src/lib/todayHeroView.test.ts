import { describe, expect, it } from "vitest";

import { buildDecisionQueue, type DecisionItem } from "./decisionQueue";
import { reasonToLines, TODAY_COPY, nextLockLine, todayAlsoRows, todayAlsoSub, todayHandledSub, todayDoFirstView, todayGainText, todayPriorityFromSwap, todayRoomTone } from "./todayHeroView";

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

describe("do this first hero", () => {
  const wire: DecisionItem = {
    category: "top_priority", headline: "Add Qadir Ismail", reason: "He is the direct backup to your injured starter, so he gets the work. It helps you now.", destination: "waivers",
    route_player_id: "q", route_player_name: "Qadir Ismail", route_player_position: "TE", route_player_team: "CHI", route_player_tier: "", route_player_score: 60, mentioned_players: [], presentation: null,
  };
  const q = buildDecisionQueue({ now: new Date(2026, 11, 15, 12), moves: [], thisWeek: null, items: [wire], tradeWindow: null });
  it("leads with the waiver as a sentence, a green bid and the whole reason", () => {
    const v = todayDoFirstView(q.next!, "Bid $0-$1");
    expect(v.kicker).toBe("Do this first · Waivers");
    expect(v.title).toBe("Claim Q. Ismail");
    expect(v.subtitle).toBe("TE · CHI");
    expect(v.bid).toEqual({ value: "$0-$1", label: "suggested bid" });
    expect(v.reason).toBe(wire.reason);
    expect(v.reason?.includes("…")).toBe(false);
  });
  it("splits a semicolon-joined reason into clean lines and keeps every word", () => {
    expect(reasonToLines("two starters are out; the best healthy swap is on your bench; lineups lock Sunday;")).toEqual(["Two starters are out", "The best healthy swap is on your bench", "Lineups lock Sunday"]);
    expect(reasonToLines("One sentence. No semicolons.")).toEqual(["One sentence. No semicolons."]);
    expect(reasonToLines(null)).toEqual([]);
    expect(todayDoFirstView(q.next!, null).reasonLines).toEqual([wire.reason]);
  });
  it("lists the next ranked actions and formats the next lock", () => {
    expect(todayAlsoRows(q.all, 3)[0].title).toBe("Claim Q. Ismail");
    expect(nextLockLine(null)).toBeNull();
    expect(nextLockLine(Date.parse("2026-12-20T18:00:00Z"))).toMatch(/^Next lock: /);
  });
});

describe("today row sublines", () => {
  it("joins the kind tag and the reason, and the label and note, with a middle dot", () => {
    expect(todayAlsoSub({ tag: "Lineup", detail: "2 starters questionable" })).toBe("Lineup · 2 starters questionable");
    expect(todayAlsoSub({ tag: "Waivers", detail: null })).toBe("Waivers");
    expect(todayHandledSub({ label: "Lineup", note: "6 of 6 active" })).toBe("Lineup · 6 of 6 active");
    expect(todayHandledSub({ label: "Lineup" })).toBe("Lineup");
  });
});
