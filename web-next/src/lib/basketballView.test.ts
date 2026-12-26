import { describe, expect, it } from "vitest";

import { bbCardView, bbDateRange, bbHeadline, bbLocksIn, bbScreen, bbSheetView, bbGameLine, BB_COPY, bbIntro, bbReplacePick } from "./basketballView";
import { game, pick, week } from "./basketballFixtures";

const TZ = "America/New_York";

describe("basketballView", () => {
  it("formats the game line and the lock countdown", () => {
    expect(bbGameLine(game("g", "2027-01-07T02:00:00Z"), TZ)).toBe("Wed at DEN, 9:00 pm");
    expect(bbGameLine(game("g", "2027-01-08T00:30:00Z", { is_home: true, opponent_team_id: "CHI" }), TZ)).toBe("Thu vs CHI, 7:30 pm");
    expect(bbGameLine(game("g", null as unknown as string), TZ)).toBe("At DEN, time to be set");
    expect(bbLocksIn(100800)).toBe("Locks in 1d 4h");
    expect(bbLocksIn(79200)).toBe("Locks in 22h");
    expect(bbLocksIn(600)).toBe("Locks in 10m");
    expect(bbLocksIn(5)).toBe("Locks in under a minute");
    expect(bbLocksIn(null)).toBe("");
  });

  it("takes every count from the response (no fixed squad size, teams or games per week)", () => {
    for (const n of [1, 3, 11]) {
      const picks = Array.from({ length: n }, (_, i) => pick(`p${i}`, `Player ${i}`));
      expect(bbHeadline(picks)).toBe(`${n} ${n === 1 ? "player" : "players"}, ${n} ${n === 1 ? "pick" : "picks"}`);
    }
    const two = pick("a", "A", { options: [game("x", "2027-01-07T02:00:00Z"), game("y", "2027-01-08T02:00:00Z")] });
    const five = pick("b", "B", { options: ["1", "2", "3", "4", "5"].map((i) => game(i, "2027-01-07T02:00:00Z")) });
    expect(bbSheetView(two, TZ).meta).toContain("2 games this week");
    expect(bbSheetView(five, TZ).meta).toContain("5 games this week");
    expect(bbHeadline([pick("n", "N", { state: "no_game", game: null, options: [] })])).toBe("1 player, 0 picks");
  });

  it("shows the date range with an exclusive end bound", () => {
    expect(bbDateRange({ start_utc: "2027-01-05T05:00:00Z", end_utc: "2027-01-12T05:00:00Z" }, TZ)).toBe("Jan 5 to Jan 11");
  });

  it("picks the screen state from the response", () => {
    expect(bbScreen(null)).toBe("unavailable");
    expect(bbScreen({ ok: false, reason: "not_available" })).toBe("unavailable");
    expect(bbScreen({ ok: true, reason: "no_season", picks: [] })).toBe("no_season");
    expect(bbScreen(week([]))).toBe("empty");
    expect(bbScreen(week([pick("a", "A")], { period: { period_id: "w", label: "Break", kind: "skip", start_utc: "", end_utc: "" } }))).toBe("skip");
    expect(bbScreen(week([pick("a", "A")]))).toBe("list");
  });

  it("beginner cards are one line plus Change; advanced adds the Auto or Manual tag", () => {
    const auto = pick("a", "Jalen Okafor");
    const manual = pick("b", "Marcus Vell", { source: "user", reason_text: "Your choice" });
    expect(bbCardView(auto, "beginner", TZ).sourceTag).toBe("");
    expect(bbCardView(auto, null, TZ).sourceTag).toBe("");
    expect(bbCardView(auto, "advanced", TZ).sourceTag).toBe(BB_COPY.auto);
    expect(bbCardView(manual, "advanced", TZ).sourceTag).toBe(BB_COPY.manual);
    expect(bbCardView(auto, "beginner", TZ).action).toBe("Change");
    expect(bbIntro("advanced")).not.toBe(bbIntro("beginner"));
  });

  it("marks Questionable yellow and Out red through the injury chip, and healthy as none", () => {
    expect(bbCardView(pick("a", "A", { availability: "questionable" }), null, TZ).chip?.tone).toBe("warning");
    expect(bbCardView(pick("a", "A", { availability: "out" }), null, TZ).chip?.tone).toBe("danger");
    expect(bbCardView(pick("a", "A"), null, TZ).chip).toBeNull();
  });

  it("branches the card on state: locked, voided, settled, no game", () => {
    expect(bbCardView(pick("a", "A", { state: "locked", can_change: false, locks_in_seconds: null }), null, TZ)).toMatchObject({ countdown: "Locked", canAct: false, reason: "" });
    expect(bbCardView(pick("a", "A", { state: "voided", void_reason: "He was ruled out." }), null, TZ).reason).toBe("He was ruled out.");
    expect(bbCardView(pick("a", "A", { state: "settled", points: 38.44, can_change: false, locks_in_seconds: null }), null, TZ).points).toBe("+38.4");
    expect(bbCardView(pick("a", "A", { state: "no_game", game: null, options: [], can_change: false }), null, TZ).headline).toBe("No game this week");
  });

  it("offers Keep our pick only on an open, unconfirmed automatic pick", () => {
    expect(bbSheetView(pick("a", "A"), TZ).canKeep).toBe(true);
    expect(bbSheetView(pick("a", "A", { confirmed: true }), TZ).canKeep).toBe(false);
    expect(bbSheetView(pick("a", "A", { source: "user" }), TZ).canKeep).toBe(false);
    const v = bbSheetView(pick("a", "A"), TZ);
    expect(v.whyTitle).toBe("Why we picked Wednesday");
    expect(v.lockNote).toBe("Locks Wed at 9:00 pm.");
    expect(v.rows[0]).toMatchObject({ badge: "Our pick", isCurrent: true });
  });

  it("replaces one refreshed pick and keeps the order", () => {
    const w = week([pick("a", "A"), pick("b", "B")]);
    const next = bbReplacePick(w, pick("b", "B", { confirmed: true }));
    expect(next.picks.map((p) => p.player_id)).toEqual(["a", "b"]);
    expect(next.picks[1].confirmed).toBe(true);
  });

  it("has no em-dashes, no all-caps copy and no projection words in the shared copy", () => {
    const all = JSON.stringify(BB_COPY);
    expect(all).not.toContain("—");
    expect(all).not.toMatch(/\bproj/i);
    for (const s of Object.values(BB_COPY).flat()) expect(s).not.toMatch(/^[A-Z0-9 ]{4,}$/);
  });
});
