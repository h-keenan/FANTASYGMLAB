import { describe, expect, it } from "vitest";

import { simRememberScroll, simScrollKey, simScrollToRestore, simShouldScrollTop, simTabAfterStageAction } from "./simScroll";

describe("simScrollKey", () => {
  it("a page change scrolls to the top; the same page and the first render never do", () => {
    const week = simScrollKey({ view: "game", stage: "week", tab: "home", week: 4, status: "in_season" });
    const recap = simScrollKey({ view: "game", stage: "week", tab: "home", week: 5, status: "in_season", hasRecap: true, recapIndex: 0 });
    const nextRecap = simScrollKey({ view: "game", stage: "week", tab: "home", week: 5, status: "in_season", hasRecap: true, recapIndex: 1 });
    const tab = simScrollKey({ view: "game", stage: "week", tab: "team", week: 5, status: "in_season" });
    const offseason = simScrollKey({ view: "game", stage: "offseason", tab: "home", week: 14, status: "offseason" });
    expect(simShouldScrollTop(null, week)).toBe(false);
    expect(simShouldScrollTop(week, week)).toBe(false);
    for (const next of [recap, nextRecap, tab, offseason]) expect(simShouldScrollTop(week, next)).toBe(true);
    expect(simShouldScrollTop(recap, nextRecap)).toBe(true);
  });
});

describe("stage-advancing actions", () => {
  it("land on the page that hosts the new stage, and a new offseason step scrolls to the top", () => {
    for (const action of ["start_rookie_draft", "auto_draft", "start_season", "start_playoffs"] as const) expect(simTabAfterStageAction(action)).toBe("home");
    const review = simScrollKey({ view: "game", stage: "offseason", tab: "home", status: "offseason", step: "review" });
    const draft = simScrollKey({ view: "game", stage: "offseason", tab: "home", status: "offseason", step: "rookie_draft" });
    expect(simShouldScrollTop(review, draft)).toBe(true);
  });
});

describe("scroll memory under pop-ups", () => {
  const key = simScrollKey({ view: "game", stage: "week", tab: "team", week: 4, status: "in_season" });
  const other = simScrollKey({ view: "game", stage: "week", tab: "home", week: 4, status: "in_season" });

  it("learns the offset only while nothing is open on top and the page is not settling", () => {
    let memory = simRememberScroll(null, { y: 640, key, overlayOpen: false });
    expect(memory).toEqual({ y: 640, key });
    memory = simRememberScroll(memory, { y: 0, key, overlayOpen: true }); // a pinned page reads 0
    expect(memory).toEqual({ y: 640, key });
    memory = simRememberScroll(memory, { y: 0, key, overlayOpen: false, settling: true }); // a transient reset right after close
    expect(memory).toEqual({ y: 640, key });
    memory = simRememberScroll(memory, { y: 300, key, overlayOpen: false });
    expect(memory).toEqual({ y: 300, key });
  });

  it("restores a page that lost its place, never a new page, never a page already in place", () => {
    const memory = { y: 640, key };
    expect(simScrollToRestore(memory, { y: 0, key })).toBe(640);
    expect(simScrollToRestore(memory, { y: 639.5, key })).toBeNull();
    expect(simScrollToRestore(memory, { y: 700, key })).toBeNull();
    expect(simScrollToRestore(memory, { y: 0, key: other })).toBeNull();
    expect(simScrollToRestore(null, { y: 0, key })).toBeNull();
  });

  it("a page change starts a fresh memory even while a pop-up is still closing", () => {
    const memory = simRememberScroll({ y: 640, key }, { y: 0, key: other, overlayOpen: true });
    expect(memory).toEqual({ y: 0, key: other });
    expect(simScrollToRestore(memory, { y: 0, key: other })).toBeNull();
  });
});

describe("simScrollKey for the sim recap", () => {
  it("closing the sim recap is a page change, so Continue scrolls to the top", () => {
    const recap = simScrollKey({ view: "game", stage: "week", tab: "league", simTo: true, week: 7, status: "in_season" });
    const home = simScrollKey({ view: "game", stage: "week", tab: simTabAfterStageAction("start_season"), week: 7, status: "in_season" });
    expect(recap).not.toBe(home);
    expect(simShouldScrollTop(recap, home)).toBe(true);
  });
});
