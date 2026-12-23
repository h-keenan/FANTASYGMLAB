import { describe, expect, it } from "vitest";

import { SIM_CELEBRATIONS_KEY, simCelebrationsParse, simCelebrationsSerialize, simBoardRows, simBannerAnnouncement, simBannerDismissVisible, simBannerEyebrow, simBannerMoreCount, simBannerPush, simBannerRemainingMs, simBannerSwipedUp, simMomentShortName, simPickBoardNote, simPickMomentGrade, simStreakNumber, simWeekStamp, simNoticePush, simNoticeAnnouncement, simNoticeStore } from "./simMoments";

const starter = (name: string, pts: number) => ({ player: { name }, pts, flag: null });

describe("Sim moments lib", () => {
  it("Celebrations defaults to on and only an explicit off turns it off", () => {
    expect(SIM_CELEBRATIONS_KEY).toBe("fd.sim.celebrations");
    expect(simCelebrationsParse(null)).toBe(true);
    expect(simCelebrationsParse("garbage")).toBe(true);
    expect(simCelebrationsParse(simCelebrationsSerialize(false))).toBe(false);
    expect(simCelebrationsParse(simCelebrationsSerialize(true))).toBe(true);
  });

  it("grades a pick by value over his slot, never below a C- and never a failing grade", () => {
    expect(simPickMomentGrade(6)).toMatchObject({ letter: "A-", line: "+6 over his slot", tone: "good" });
    expect(simPickMomentGrade(0).line).toBe("Right on his slot");
    expect(simPickMomentGrade(-6).line).toBe("6 under his slot");
    for (const v of [-80, -20, -10, -2, 0, 3, 8, 30, null, undefined]) expect(simPickMomentGrade(v).letter).toMatch(/^[ABC]/);
    expect(simPickBoardNote(6)).toBe("+6 slots");
    expect(simPickBoardNote(0)).toBe("Fair");
  });

  it("win stamp: record, movement and the top scorer as J. Surname", () => {
    const stamp = simWeekStamp({
      your_game: { result: "win", your_pts: 112.4, opp_pts: 98.1, opponent_name: "Gridiron Ghosts", optimal_pts: 118, starters: [starter("Jalen Pruitt", 31.4), starter("Marcus Hale", 12)] },
      standings: [{ is_you: true, wins: 4, losses: 2, rank: 3, rank_prev: 5 }],
    });
    expect(stamp).toMatchObject({ letter: "W", tone: "good", caption: "4-2, up to 3rd", note: "J. Pruitt led you with 31.4" });
  });

  it("loss stamp: still 5th, and a close loss blames the bench", () => {
    const stamp = simWeekStamp({
      your_game: { result: "loss", your_pts: 84.7, opp_pts: 101.9, optimal_pts: 101.9 + 0.1 + 0, starters: [starter("A B", 20)] },
      standings: [{ is_you: true, wins: 3, losses: 3, rank: 5, rank_prev: 5 }],
    });
    expect(stamp?.caption).toBe("3-3, still 5th");
    expect(stamp?.letter).toBe("L");
    const close = simWeekStamp({ your_game: { result: "loss", your_pts: 84.7, opp_pts: 90, optimal_pts: 101.9, starters: [] }, standings: [] });
    expect(close?.note).toBe("Close one, 17.2 points sat on your bench");
    expect(simWeekStamp({ your_game: null })).toBeNull();
  });

  it("a streak badge shows its count; no other badge does", () => {
    expect(simStreakNumber({ key: "win_streak", detail: "5 wins in a row (through week 7)." })).toBe(5);
    expect(simStreakNumber({ key: "loss_streak", detail: "8 losses in a row.", tier: 8 })).toBe(8);
    expect(simStreakNumber({ key: "closest_win", detail: "Won by just 0.4" })).toBeNull();
    expect(simMomentShortName("Marvin Harrison Jr.")).toBe("M. Harrison Jr.");
  });
});

describe("simBoardRows", () => {
  it("holds back the pick being revealed until it is revealed", () => {
    const board = [{ pick_no: 3 }, { pick_no: 7 }, { pick_no: 12 }, { pick_no: 15 }];
    const current = { pick_no: 15 };
    expect(simBoardRows(board, current, false)).toEqual([{ pick_no: 12 }, { pick_no: 7 }, { pick_no: 3 }]);
    expect(simBoardRows(board, current, true)).toEqual([{ pick_no: 15 }, { pick_no: 12 }, { pick_no: 7 }]);
    expect(simBoardRows([{ pick_no: 15 }], current, false)).toEqual([]);
  });
});

describe("Draft-pick banner lib", () => {
  const p = (n: number) => ({ pick_no: n, round: 2, value_over_adp: 6, player: { name: "Ja'Marr Chase", pos: "WR" } });

  it("queue: newest first, no duplicates, X clears only the visible one", () => {
    const q = simBannerPush(simBannerPush([], p(7)), p(18));
    expect(q.map((x) => x.pick_no)).toEqual([18, 7]);
    expect(simBannerPush(q, p(7)).map((x) => x.pick_no)).toEqual([7, 18]);
    expect(simBannerDismissVisible(q).map((x) => x.pick_no)).toEqual([7]);
    expect(simBannerDismissVisible([])).toEqual([]);
  });

  it("the +N more chip only shows when 2 or more are waiting", () => {
    expect([0, 1, 2, 3, 4].map(simBannerMoreCount)).toEqual([0, 0, 0, 2, 3]);
  });

  it("auto-dismiss is 6s after the last arrival and never past 8s total", () => {
    expect(simBannerRemainingMs(0, 0, 0)).toBe(6000);
    expect(simBannerRemainingMs(4000, 0, 0)).toBe(2000);
    // A new pick at 5s restarts the 6s clock, but the 8s ceiling still wins.
    expect(simBannerRemainingMs(5000, 5000, 0)).toBe(3000);
    expect(simBannerRemainingMs(9000, 9000, 0)).toBe(0);
  });

  it("swipe up needs 40px", () => {
    expect(simBannerSwipedUp(-39)).toBe(false);
    expect(simBannerSwipedUp(-40)).toBe(true);
    expect(simBannerSwipedUp(30)).toBe(false);
  });

  it("eyebrow and announcement text", () => {
    expect(simBannerEyebrow({ round: 2, pick_no: 18 })).toBe("YOUR PICK · RD 2, #18");
    expect(simBannerAnnouncement(p(18))).toBe("Your pick, round 2, number 18, J. Chase, wide receiver, grade A minus");
    expect(simBannerAnnouncement({ ...p(3), value_over_adp: 2 })).toContain("grade B plus");
  });
});

describe("Notice banner lib", () => {
  const n = (id: string, title = id) => ({ id, tone: "warning" as const, title });

  it("queue: newest first, the same id replaces instead of stacking, and the pick rules (X, +N more) apply to it", () => {
    const q = simNoticePush(simNoticePush([], n("a")), n("b"));
    expect(q.map((x) => x.id)).toEqual(["b", "a"]);
    expect(simNoticePush(q, n("a", "again")).map((x) => x.title)).toEqual(["again", "b"]);
    expect(simBannerDismissVisible(q).map((x) => x.id)).toEqual(["a"]);
    expect([1, 2, 3, 4].map((len) => simBannerMoreCount(len))).toEqual([0, 0, 2, 3]);
  });

  it("uses the pick banner's 6s / 8s clock", () => {
    expect(simBannerRemainingMs(0, 0, 0)).toBe(6000);
    expect(simBannerRemainingMs(5000, 5000, 0)).toBe(3000);
  });

  it("announces the title and the line", () => {
    expect(simNoticeAnnouncement({ title: "Claim lost: J. Chase", line: "Another team got him first" })).toBe("Claim lost: J. Chase. Another team got him first");
    expect(simNoticeAnnouncement({ title: "Your roster is full" })).toBe("Your roster is full");
  });

  it("the store pushes, notifies subscribers, never stacks one id twice, and clears", () => {
    simNoticeStore.clear();
    let calls = 0;
    const off = simNoticeStore.subscribe(() => {
      calls += 1;
    });
    simNoticeStore.push({ tone: "danger", title: "Roster is full" });
    simNoticeStore.push({ tone: "danger", title: "Roster is full" }); // the same words twice banner twice
    expect(simNoticeStore.get().map((x) => x.title)).toEqual(["Roster is full", "Roster is full"]);
    simNoticeStore.push({ id: "waiver:1", tone: "success", title: "Claim won: J. Chase" });
    simNoticeStore.push({ id: "waiver:1", tone: "success", title: "Claim won: J. Chase" });
    expect(simNoticeStore.get().filter((x) => x.id === "waiver:1")).toHaveLength(1);
    simNoticeStore.set(simBannerDismissVisible(simNoticeStore.get()));
    expect(simNoticeStore.get()).toHaveLength(2);
    simNoticeStore.clear();
    expect(simNoticeStore.get()).toEqual([]);
    expect(calls).toBe(6);
    off();
    simNoticeStore.push({ tone: "muted", title: "x" });
    expect(calls).toBe(6);
    simNoticeStore.clear();
  });
});
