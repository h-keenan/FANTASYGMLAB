import { describe, expect, it } from "vitest";
import {
  AUTO_DRAFT_COPY,
  AUTO_DRAFT_MODES,
  autoPick,
  biggestNeedPosition,
  clockExpired,
  clockSecondsLeft,
  clockStartAfterReturn,
  clockStartFromServer,
  SIM_RETURN_GRACE_SECONDS,
  clockText,
  livePreviewPick,
  shouldAutoDraftNow,
  type AutoPickCandidate,
} from "./autoDraft";

const pool: AutoPickCandidate[] = [
  { id: "wr1", pos: "WR", value: 98, adp: 1.2 },
  { id: "rb1", pos: "RB", value: 90, adp: 4 },
  { id: "rb2", pos: "RB", value: 90, adp: 3 },
  { id: "te1", pos: "TE", value: 70, adp: 20 },
];
const needs = [
  { pos: "QB", have: 1, starters: 1 },
  { pos: "RB", have: 0, starters: 2 },
  { pos: "WR", have: 2, starters: 2 },
  { pos: "TE", have: 0, starters: 1 },
];

describe("autoPick", () => {
  it("Best for my team fills the biggest roster need first, then value", () => {
    expect(autoPick({ pool, needs, mode: "team" })?.id).toBe("rb2"); // RB short by 2 beats TE short by 1; WR is the top value but full
  });
  it("Best value ignores need", () => {
    expect(autoPick({ pool, needs, mode: "value" })?.id).toBe("wr1");
  });
  it("defaults to Best for my team", () => {
    expect(autoPick({ pool, needs })?.id).toBe("rb2");
  });
  it("the queue goes first in both modes, skipping players already taken", () => {
    for (const mode of ["team", "value"] as const) {
      expect(autoPick({ pool, needs, mode, queue: ["gone", "te1", "rb1"] })?.id).toBe("te1");
    }
  });
  it("an empty queue falls to the mode", () => {
    expect(autoPick({ pool, needs, mode: "value", queue: [] })?.id).toBe("wr1");
  });
  it("breaks value ties by ADP, then id", () => {
    expect(autoPick({ pool: [{ id: "b", pos: "RB", value: 5, adp: 2 }, { id: "a", pos: "RB", value: 5, adp: 2 }], mode: "value" })?.id).toBe("a");
    expect(autoPick({ pool: pool.filter((p) => p.pos === "RB"), mode: "value" })?.id).toBe("rb2");
  });
  it("with no need left it takes the best value", () => {
    const full = needs.map((n) => ({ ...n, have: n.starters }));
    expect(autoPick({ pool, needs: full, mode: "team" })?.id).toBe("wr1");
  });
  it("a need with nobody left on the board is skipped", () => {
    expect(autoPick({ pool: pool.filter((p) => p.pos !== "RB"), needs, mode: "team" })?.id).toBe("te1");
  });
  it("returns null for an empty pool", () => {
    expect(autoPick({ pool: [], needs, mode: "team", queue: ["x"] })).toBeNull();
    expect(biggestNeedPosition(needs, [])).toBeNull();
  });
});

describe("pick clock and the switch", () => {
  it("counts down and formats", () => {
    expect(clockSecondsLeft(0, 18_000)).toBe(72);
    expect(clockText(72)).toBe("01:12");
    expect(clockSecondsLeft(0, 999_000)).toBe(0);
  });
  it("expiry fires only on your turn with nothing in flight", () => {
    expect(clockExpired({ secondsLeft: 0, onClock: true, complete: false, busy: false })).toBe(true);
    expect(clockExpired({ secondsLeft: 1, onClock: true, complete: false, busy: false })).toBe(false);
    expect(clockExpired({ secondsLeft: 0, onClock: false, complete: false, busy: false })).toBe(false);
    expect(clockExpired({ secondsLeft: 0, onClock: true, complete: false, busy: true })).toBe(false);
    expect(clockExpired({ secondsLeft: 0, onClock: true, complete: true, busy: false })).toBe(false);
  });
  it("the switch picks only while on, and turning it off hands control back mid-draft", () => {
    const turn = { onClock: true, complete: false, busy: false };
    expect(shouldAutoDraftNow({ enabled: false, ...turn })).toBe(false);
    expect(shouldAutoDraftNow({ enabled: true, ...turn })).toBe(true);
    expect(shouldAutoDraftNow({ enabled: false, ...turn })).toBe(false); // switched back off
    expect(shouldAutoDraftNow({ enabled: true, ...turn, busy: true })).toBe(false);
    expect(shouldAutoDraftNow({ enabled: true, ...turn, onClock: false })).toBe(false);
  });
});

describe("Sleeper preview", () => {
  const recs = [{ player_id: "r1", name: "A. Rec", position: "RB", team: "ATL" }];
  const rankings = [
    { player_id: "x", name: "X. One", position: "WR", team: "CIN", base_value: 80, overall_rank: 2 },
    { player_id: "y", name: "Y. Two", position: "WR", team: "LAR", base_value: 80, overall_rank: 1 },
    { player_id: "z", name: "Z. Three", position: "TE", team: "LV", base_value: null, overall_rank: 3 },
  ];
  it("team is the top recommendation, value is the top base value", () => {
    expect(livePreviewPick(recs, rankings, "team")?.player_id).toBe("r1");
    expect(livePreviewPick(recs, rankings, "value")?.player_id).toBe("y");
  });
  it("is null with nothing to show", () => {
    expect(livePreviewPick([], [], "team")).toBeNull();
    expect(livePreviewPick([], [], "value")).toBeNull();
  });
});

describe("copy lint", () => {
  const all = [AUTO_DRAFT_COPY.title, AUTO_DRAFT_COPY.on, AUTO_DRAFT_COPY.off, AUTO_DRAFT_COPY.order, AUTO_DRAFT_COPY.sleeper, AUTO_DRAFT_COPY.sleeperNote, ...AUTO_DRAFT_MODES.flatMap((m) => [m.label, m.note])];
  it("has no em-dash, emoji, exclamation or Premium", () => {
    for (const text of all) {
      expect(text).not.toMatch(/[—–]|&mdash;|--/);
      expect(text).not.toMatch(/[\u{1F000}-\u{1FAFF}\u{2705}\u{274C}\u{2728}\u{26A0}]/u);
      expect(text).not.toMatch(/!|Premium/);
    }
  });
  it("says plainly that Sleeper drafts are read-only", () => {
    expect(AUTO_DRAFT_COPY.sleeper).toMatch(/Sleeper drafts are read-only/);
    expect(AUTO_DRAFT_COPY.sleeper).toMatch(/only shows who we would take/);
  });
  it("names the two modes", () => {
    expect(AUTO_DRAFT_MODES.map((m) => m.label)).toEqual(["Best for my team", "Best value"]);
  });
});

describe("clockStartAfterReturn", () => {
  it("leaves a fair grace after the tab was away", () => {
    expect(clockStartAfterReturn(0, 10_000)).toBe(0);
    expect(clockSecondsLeft(clockStartAfterReturn(0, 200_000), 200_000)).toBe(SIM_RETURN_GRACE_SECONDS);
    expect(clockSecondsLeft(clockStartAfterReturn(0, 80_000), 80_000)).toBe(SIM_RETURN_GRACE_SECONDS);
  });
});

describe("clockStartFromServer", () => {
  it("shows the seconds the server says are left, whatever the device clock reads", () => {
    for (const now of [0, 1_700_000_000_000, 5_000_000_000_000]) {
      const start = clockStartFromServer({ seconds_left: 42, total: 90 }, now);
      expect(start).not.toBeNull();
      expect(clockSecondsLeft(start as number, now)).toBe(42);
    }
  });
  it("a fresh full clock for a person who was away, and no stamp means the caller starts its own", () => {
    expect(clockSecondsLeft(clockStartFromServer({ seconds_left: 90, total: 90 }, 5_000) as number, 5_000)).toBe(90);
    expect(clockStartFromServer(null, 5_000)).toBeNull();
    expect(clockStartFromServer(undefined, 5_000)).toBeNull();
  });
  it("never shows more than the full clock or less than none", () => {
    expect(clockSecondsLeft(clockStartFromServer({ seconds_left: 500, total: 90 }, 9_000) as number, 9_000)).toBe(90);
    expect(clockSecondsLeft(clockStartFromServer({ seconds_left: -5, total: 90 }, 9_000) as number, 9_000)).toBe(0);
  });
});
