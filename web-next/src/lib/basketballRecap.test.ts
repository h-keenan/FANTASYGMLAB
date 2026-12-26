import { describe, expect, it } from "vitest";

import { BB_RECAP_COPY, bbBuildRecap, bbLesson, bbRecapShareLines, bbWeekIsComplete } from "./basketballRecap";
import { game, pick, week } from "./basketballFixtures";

const TZ = "America/New_York";
const short = (n: string) => `${n[0]}. ${n.split(" ").slice(1).join(" ")}`;
const settled = (id: string, name: string, points: number, over = {}) =>
  pick(id, name, { state: "settled", can_change: false, points, game: game(`${id}-g`, "2027-01-07T11:00:00Z", { is_home: true, opponent_team_id: "CHI" }), ...over });

describe("basketballRecap", () => {
  it("builds the recap from settled picks only, best first, with the average and the tags", () => {
    const w = week([
      settled("a", "Dario Tesfaye", 25.3, { reopened: true }),
      settled("b", "Marcus Vell", 48.2),
      settled("c", "Jalen Okafor", 41),
      pick("d", "Open Player"),
      pick("e", "Voided Player", { state: "voided", can_change: false, points: 0 }),
    ]);
    const r = bbBuildRecap(w, short, TZ)!;
    expect(r.rows.map((x) => x.name)).toEqual(["Marcus Vell", "Jalen Okafor", "Dario Tesfaye"]);
    expect(r.total).toBe("114.5");
    expect(r.countLabel).toBe("points from 3 picks");
    expect(r.average).toBe("Average pick: 38.2 points.");
    expect(r.rows.map((x) => x.best)).toEqual([true, false, false]);
    expect(r.rows.map((x) => x.repicked)).toEqual([false, false, true]);
    expect(r.rows[0].game).toBe("Thu vs CHI");
    expect(r.rows[0].pointsText).toBe("48.2");
  });

  it("returns null while nothing has settled and drops the best tag for a single pick", () => {
    expect(bbBuildRecap(week([pick("a", "A B")]), short)).toBeNull();
    const one = bbBuildRecap(week([settled("a", "Ann Bee", 30)]), short, TZ)!;
    expect(one.rows[0].best).toBe(false);
    expect(one.lesson).toBe("");
    expect(one.countLabel).toBe("points from 1 pick");
  });

  it("takes every count from the response, whatever the squad size", () => {
    for (const n of [2, 5, 11]) {
      const picks = Array.from({ length: n }, (_, i) => settled(`p${i}`, `Player ${i}`, 20 + i));
      const r = bbBuildRecap(week(picks), short, TZ)!;
      expect(r.count).toBe(n);
      expect(r.rows).toHaveLength(n);
    }
  });

  it("knows when the week is complete", () => {
    expect(bbWeekIsComplete(week([]))).toBe(false);
    expect(bbWeekIsComplete(week([settled("a", "A B", 1), pick("b", "C D", { state: "no_game", game: null })]))).toBe(true);
    expect(bbWeekIsComplete(week([settled("a", "A B", 1), pick("b", "C D", { state: "voided", can_change: false })]))).toBe(true);
    expect(bbWeekIsComplete(week([settled("a", "A B", 1), pick("b", "C D", { state: "voided", can_change: true })]))).toBe(false);
    expect(bbWeekIsComplete(week([settled("a", "A B", 1), pick("b", "C D", { state: "locked" })]))).toBe(false);
  });

  it("writes one lesson from why the best pick was chosen, and says nothing for an unknown reason", () => {
    const best = settled("a", "Marcus Vell", 48, { reason_code: "rested" });
    expect(bbLesson(best, short)).toContain("M. Vell scored the most");
    expect(bbLesson(settled("a", "Marcus Vell", 48, { source: "user" }), short)).toContain("You chose M. Vell's game");
    expect(bbLesson(settled("a", "Marcus Vell", 48, { reason_code: "avoids_back_to_back" }), short)).toContain("back-to-back");
    expect(bbLesson(settled("a", "Marcus Vell", 48, { reason_code: "few_games" }), short)).toContain("few games");
    expect(bbLesson(settled("a", "Marcus Vell", 48, { reason_code: "something_new" }), short)).toBe("");
  });

  it("keeps the copy free of em-dashes, emoji and red wording", () => {
    const r = bbBuildRecap(week([settled("a", "Ann Bee", 30), settled("b", "Cy Dee", 20)]), short, TZ)!;
    const all = JSON.stringify([BB_RECAP_COPY, r, bbRecapShareLines(r, short)]);
    expect(all).not.toMatch(/—|–/);
    expect(all).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("makes plain share lines", () => {
    const r = bbBuildRecap(week([settled("a", "Ann Bee", 30), settled("b", "Cy Dee", 20)]), short, TZ)!;
    expect(bbRecapShareLines(r, short)).toEqual([
      "Week 9: 50.0 points from 2 picks.",
      "Average pick: 25.0 points.",
      "Best pick: A. Bee, 30.0.",
      "Play basketball picks on FantasyDesk.",
    ]);
  });
});
