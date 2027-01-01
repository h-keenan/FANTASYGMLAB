import { describe, expect, it } from "vitest";

import { backLabelFor, backTargetFor, isBackTarget, recordVisit, type TrailEntry } from "./backTrail";

const visit = (trail: TrailEntry[], path: string, pos: number, href = path) => recordVisit(trail, { path, href, pos });

describe("backTrail", () => {
  it("goes back to the page the person came from, by its exact distance", () => {
    let t = visit([], "/players/L1", 0, "/players/L1?name=X");
    t = visit(t, "/players/L1/4046", 1);
    expect(backTargetFor(t, { path: "/players/L1/4046", pos: 1 })).toMatchObject({ href: "/players/L1?name=X", steps: 1, label: "Players" });
  });

  it("has no target for a first page (shared link, new tab): the caller falls back to the parent", () => {
    const t = visit([], "/players/L1/4046", 0);
    expect(backTargetFor(t, { path: "/players/L1/4046", pos: 0 })).toBeNull();
    expect(backTargetFor([], { path: "/x", pos: 0 })).toBeNull();
  });

  it("skips same-page entries (a query or hash change) so Back never looks like it did nothing", () => {
    let t = visit([], "/dashboard/L1", 0);
    t = visit(t, "/waivers/L1", 1);
    t = visit(t, "/waivers/L1", 2, "/waivers/L1?tab=all");
    t = visit(t, "/waivers/L1", 3, "/waivers/L1?tab=all#x");
    expect(backTargetFor(t, { path: "/waivers/L1", pos: 3 })).toMatchObject({ href: "/dashboard/L1", steps: 3 });
  });

  it("drops entries ahead of the position after browser Back, and keeps the trail right on Forward", () => {
    let t = visit([], "/a", 0);
    t = visit(t, "/b", 1);
    t = visit(t, "/c", 2);
    t = visit(t, "/b", 1); // browser Back to /b
    expect(t.map((e) => e.path)).toEqual(["/a", "/b"]);
    expect(backTargetFor(t, { path: "/b", pos: 1 })?.path).toBe("/a");
    t = visit(t, "/c", 2); // forward again
    expect(backTargetFor(t, { path: "/c", pos: 2 })?.path).toBe("/b");
  });

  it("replaces the entry when the same position shows another page (a redirect or router.replace)", () => {
    let t = visit([], "/a", 0);
    t = visit(t, "/b", 1);
    t = visit(t, "/c", 1);
    expect(t.map((e) => e.path)).toEqual(["/a", "/c"]);
  });

  it("never keeps the landing, sign-in, onboarding, import or redirect pages, and clears the trail on them", () => {
    for (const p of ["/", "/connect-league", "/alerts/L1", "/portfolio", "/league-recaps/L1", "/live-draft/L1"]) expect(isBackTarget(p)).toBe(false);
    expect(isBackTarget("/players/L1")).toBe(true);
    expect(isBackTarget("/start-your-first-league")).toBe(true); // a real guide page people read, not a redirect
    let t = visit([], "/players/L1", 0);
    t = visit(t, "/", 1);
    expect(t).toEqual([]);
    t = visit(t, "/account", 2);
    expect(backTargetFor(t, { path: "/account", pos: 2 })).toBeNull();
  });

  it("goes page by page down a long trail and ends (it is a history step, so two pages cannot ping-pong)", () => {
    let t: TrailEntry[] = [];
    const seq = ["/a", "/b", "/a", "/b", "/a"];
    seq.forEach((p, i) => (t = visit(t, p, i)));
    let at = { path: "/a", pos: 4 };
    const seen: string[] = [];
    for (let i = 0; i < 10; i += 1) {
      const next = backTargetFor(t, at);
      if (!next) break;
      seen.push(next.path);
      at = { path: next.path, pos: at.pos - next.steps };
      t = visit(t, at.path, at.pos);
    }
    expect(seen).toEqual(["/b", "/a", "/b", "/a"]);
  });

  it("can skip the other steps of a flow (the lessons)", () => {
    let t = visit([], "/friends", 0);
    t = visit(t, "/learn/one", 1);
    t = visit(t, "/learn/two", 2);
    expect(backTargetFor(t, { path: "/learn/two", pos: 2 }, { skip: (p) => p.startsWith("/learn/") })).toMatchObject({ href: "/friends", steps: 2 });
  });

  it("names a page without a title plainly", () => {
    expect(backLabelFor("/nowhere-known/1")).toBe("Back");
  });
});
