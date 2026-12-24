import { describe, expect, it } from "vitest";

import { wrappedCountText, chartX, chartYRank, smoothPath, wrappedInitials, wrappedLetterFraction, wrappedLuckTone, wrappedPosterKey, wrappedPosterText, wrappedRingFraction, wrappedSlides, type ChartBox } from "./wrappedDeck";
import type { WrappedCard, WrappedDeck } from "./wrapped";

const P = { id: "1", headshot_id: "4034", name: "Bijan Robinson", pos: "RB", team: "ATL" };
const card = (id: string, data: Record<string, unknown> | null, extra: Partial<WrappedCard> = {}): WrappedCard => ({ id, eyebrow: "EYE", title: `T ${id}`, sub: null, pro: false, locked: false, data, ...extra });
const realCards: WrappedCard[] = [
  card("intro", { record: "10-4", outcome: "Rank 2 of 12", rank: 2, teams: 12, points_for: 1684.3, weeks: 14 }),
  card("mvp", { player: P, pts: 287.4, over_proj: null, ppg: 20.5, best: { week: null, pts: 41.2 }, share: 17 }),
  card("weeks", { best: { week: 7, pts: 143.2, opp_pts: 120, opponent: "Hawks" }, worst: { week: 8, pts: 91, opp_pts: 88.6, opponent: "Wolves" }, series: [{ week: 6, pts: 100 }, { week: 7, pts: 143.2 }, { week: 8, pts: 91 }] }),
  card("rival", { opponent: "Bay Area Bandits", meetings: 3, wins: 2, losses: 1, ties: 0, my_pts: 371.2, their_pts: 366.9, closest_win: { week: 4, margin: 0.8 }, closest_loss: { week: 15, margin: 5.1 } }),
  card("luck", { actual_wins: 10, expected_wins: 11.4, diff: -1.4, games: 14 }),
  card("journey", { ranks: [6, 4, 3, 1, 2], weeks: [1, 2, 3, 4, 5], teams: 12 }),
];
const deck = (cards: WrappedCard[], extra: Partial<WrappedDeck> = {}): WrappedDeck => ({ kind: "real", partial: false, season_label: "2026 season", team_name: "Gridiron Ghosts", cards, ...extra });

describe("wrappedSlides", () => {
  it("builds only the slides the data supports for a real league and ends on the share poster", () => {
    const slides = wrappedSlides(deck(realCards))!;
    expect(slides.map((s) => s.key)).toEqual(["intro", "mvp", "weeks", "rival", "luck", "journey", "share"]);
  });

  it("returns null when there is no intro card (the Draft and Watch report keeps its own cards)", () => {
    expect(wrappedSlides(deck([card("watch_hits", { rows: [] })]))).toBeNull();
  });

  it("shows the same wins-vs-expected on the intro and the luck gauge, neutral when negative", () => {
    const slides = wrappedSlides(deck(realCards))!;
    const intro = slides[0].body;
    const luck = slides.find((s) => s.key === "luck")!.body;
    if (intro.kind !== "intro" || luck.kind !== "luck") throw new Error("shape");
    const tile = intro.tiles.find((t) => t.label === "Wins vs expected")!;
    expect(tile.value).toBe("-1.4");
    expect(luck.diff).toBe("-1.4");
    expect(tile.tone).toBe("neutral");
    expect(luck.diffTone).toBe("neutral");
    expect(wrappedLuckTone(0.8)).toBe("good");
  });

  it("drops a slide whose card is missing or lacks numbers instead of inventing them", () => {
    const thin = realCards.filter((c) => c.id !== "rival" && c.id !== "journey").map((c) => (c.id === "weeks" ? card("weeks", { best: { week: 7, pts: 143 }, worst: { week: 8 } }) : c));
    expect(wrappedSlides(deck(thin))!.map((s) => s.key)).toEqual(["intro", "mvp", "luck", "share"]);
    const noPoints = realCards.map((c) => (c.id === "intro" ? card("intro", { record: "10-4", rank: 2 }) : c));
    const intro = wrappedSlides(deck(noPoints))![0].body;
    if (intro.kind !== "intro") throw new Error("shape");
    expect(intro.tiles.map((t) => t.label)).toEqual(["Final rank", "Wins vs expected"]);
  });

  it("falls back to the two blocks when the weekly series is missing, and keeps the rival honest for one meeting", () => {
    const cards = realCards.map((c) => (c.id === "weeks" ? card("weeks", { best: { week: 7, pts: 143 }, worst: { week: 8, pts: 91 } }) : c.id === "rival" ? card("rival", { opponent: "Hawks", meetings: 1, wins: 0, losses: 1, ties: 0, my_pts: 90, their_pts: 91, closest_win: null, closest_loss: { week: 3, margin: 1 } }) : c));
    const slides = wrappedSlides(deck(cards))!;
    const weeks = slides.find((s) => s.key === "weeks")!.body;
    if (weeks.kind !== "weeks") throw new Error("shape");
    expect(weeks.series).toEqual([]);
    const rival = slides.find((s) => s.key === "rival")!;
    expect(rival.header.subtitle).toBe("The game that came closest");
    if (rival.body.kind !== "rival") throw new Error("shape");
    expect(rival.body.theirs.leads).toBe(true);
    expect(rival.body.tiles.map((t) => t.label)).toEqual(["Your record", "Closest loss"]);
  });

  it("adds moves and grade for the sim, locks the trade for a free viewer, and picks the poster tiles from what exists", () => {
    const sim = [
      ...realCards,
      card("trades", { best: { week: 5, grade: "A-", got: [P], sent: [{ ...P, id: "2", name: "Garrett Wilson" }], net: 38.5 }, worst: null }),
      card("waiver", { player: { ...P, id: "3", name: "Tyler McBride" }, net: 52.1, pts: 90, week: 3, dropped: { ...P, id: "4", name: "Brock Hall" } }),
      card("grade", { overall: "A-", subs: [{ label: "Draft", letter: "B+" }, { label: "Trades", letter: "-" }] }),
      card("persona", { name: "The Tinkerer", glyph: "swap", lines: ["11 waiver pickups"], runner_up: "The Closer" }),
    ];
    const slides = wrappedSlides(deck(sim, { kind: "sim" }))!;
    expect(slides.map((s) => s.key)).toEqual(["intro", "mvp", "weeks", "rival", "moves", "luck", "journey", "grade", "share"]);
    const grade = slides.find((s) => s.key === "grade")!.body;
    if (grade.kind !== "grade") throw new Error("shape");
    expect(grade.subs.map((s) => s.label)).toEqual(["Draft"]);
    expect(grade.persona).toBe("The Tinkerer");
    const poster = slides[slides.length - 1].body;
    if (poster.kind !== "share") throw new Error("shape");
    expect(poster.poster.tiles.map((t) => t.label)).toEqual(["Best week", "Manager grade", "Best trade"]);
    expect(poster.poster.tiles[2].value).toBe("+38.5");
    expect(poster.poster.outcomeLine).toBe("Rank 2 of 12");

    const locked = sim.map((c) => (c.id === "trades" ? card("trades", null, { locked: true, pro: true }) : c));
    const lockedMoves = wrappedSlides(deck(locked, { kind: "sim" }))!.find((s) => s.key === "moves")!.body;
    if (lockedMoves.kind !== "moves") throw new Error("shape");
    expect(lockedMoves.tradeLocked).toBe(true);
    expect(lockedMoves.pickup?.net).toBe("+52.1");
  });

  it("poster text and key are stable and carry no em-dash", () => {
    const slides = wrappedSlides(deck(realCards))!;
    const body = slides[slides.length - 1].body;
    if (body.kind !== "share") throw new Error("shape");
    const text = wrappedPosterText(body.poster);
    expect(text).toContain("10-4");
    expect(text).toContain("B. Robinson");
    expect(text).not.toContain("—");
    expect(wrappedPosterKey(body.poster)).toBe(wrappedPosterKey(body.poster));
  });
});

describe("wrapped helpers", () => {
  it("initials, ring fraction and letter fractions", () => {
    expect(wrappedInitials("Gridiron Ghosts")).toBe("GG");
    expect(wrappedInitials("Comets")).toBe("CO");
    expect(wrappedInitials("")).toBe("?");
    expect(wrappedRingFraction("10-4")).toBeCloseTo(10 / 14);
    expect(wrappedRingFraction("9-4-1")).toBeCloseTo(9.5 / 14);
    expect(wrappedRingFraction("nope")).toBeNull();
    expect(wrappedLetterFraction("A-")).toBeLessThan(wrappedLetterFraction("A")!);
    expect(wrappedLetterFraction("-")).toBeNull();
  });

  it("chart geometry keeps end dots and the first label clear of the edges", () => {
    const box: ChartBox = { width: 360, height: 200, left: 44, right: 24, top: 16, bottom: 16 };
    expect(chartX(box, 0, 14)).toBe(44);
    expect(chartX(box, 13, 14)).toBe(336);
    expect(chartX(box, 13, 14) + 6).toBeLessThanOrEqual(box.width);
    expect(chartYRank(box, 1, 12)).toBe(16);
    expect(chartYRank(box, 12, 12)).toBe(184);
    const d = smoothPath([{ x: 0, y: 10 }, { x: 10, y: 0 }, { x: 20, y: 10 }]);
    expect(d.startsWith("M0.0 10.0")).toBe(true);
    expect(d.match(/C/g)).toHaveLength(2);
  });

  it("count-up keeps the shape of the final text and lands exactly on it", () => {
    expect(wrappedCountText("10-4", 0)).toBe("0-0");
    expect(wrappedCountText("10-4", 1)).toBe("10-4");
    expect(wrappedCountText("1,684", 1)).toBe("1,684");
    expect(wrappedCountText("+38.5", 0)).toBe("+0.0");
    expect(wrappedCountText("-1.4", 1)).toBe("-1.4");
  });

  it("the rank journey puts its ticks on the ranks the manager actually had", () => {
    const slides = wrappedSlides(deck(realCards))!;
    const j = slides.find((s) => s.key === "journey")!.body;
    if (j.kind !== "journey") throw new Error("shape");
    expect([j.lo, j.hi]).toEqual([1, 6]);
    expect(j.ticks).toEqual([1, 4, 6]);
    expect(j.tiles.map((t) => t.value)).toEqual(["6th", "1st", "2nd"]);
  });
});
