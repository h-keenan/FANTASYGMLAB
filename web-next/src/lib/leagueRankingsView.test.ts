import { describe, expect, it } from "vitest";

import { hasGap, moreTeamsLabel, orderTeams, rankFraction, rankText, rankTone, rankingsHeroView, rankingsRowView, seatChips, seeAllTeamsLabel, topAndYou, type RankingsTeamLike } from "./leagueRankingsView";

function team(i: number, over: Partial<RankingsTeamLike> = {}): RankingsTeamLike {
  return {
    roster_id: String(i), team_name: `Team ${i}`, owner_name: `owner${i}`, record_label: `${12 - i}-${i}`, points_for_label: "1,000.0",
    standing_rank: i, power_rank: 13 - i, power_rank_tied: false, power_score: 5000 + i,
    franchise_rank: 3, franchise_rank_tied: false, draft_capital_rank: 1, draft_capital_rank_tied: false,
    starter_rank: 11, starter_rank_tied: false, bench_rank: 4, bench_rank_tied: false, ...over,
  };
}
const teams = Array.from({ length: 12 }, (_, i) => team(i + 1));

describe("leagueRankingsView", () => {
  it("words ranks and tones them green only in the top third, never red", () => {
    expect(rankText(4)).toBe("#4");
    expect(rankText(4, true)).toBe("T4");
    expect(rankText(null)).toBe("N/A");
    expect(rankFraction(1, 12)).toBe(1);
    expect(rankTone(3, 12)).toBe("positive");
    expect(rankTone(11, 12)).toBe("neutral");
    expect(rankTone(null, 12)).toBe("neutral");
  });

  it("lights playoff seats and the viewer's own seat", () => {
    const chips = seatChips(12, 9, 6);
    expect(chips).toHaveLength(12);
    expect(chips.filter((c) => c.state === "playoff").map((c) => c.n)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(chips.find((c) => c.state === "you")?.n).toBe(9);
  });

  it("words each rank as one line with a bar position that holds for 8 to 32 teams and ties", () => {
    for (const total of [8, 12, 32]) {
      const first = rankingsHeroView(team(1, { power_rank: 1 }), total, { standingsAvailable: true });
      expect(first.powerSeat.rankText).toBe(`#1 of ${total}`);
      expect(first.powerSeat.fill).toBe(1);
      expect(first.powerSeat.tone).toBe("positive");
      const last = rankingsHeroView(team(total, { power_rank: total }), total, { standingsAvailable: true });
      expect(last.powerSeat.fill).toBeGreaterThan(0);
      expect(last.powerSeat.fill).toBeLessThanOrEqual(0.125);
      expect(last.powerSeat.tone).toBe("neutral");
    }
    const tied = rankingsHeroView(team(3, { power_rank: 3, power_rank_tied: true }), 8, { standingsAvailable: true });
    expect(tied.powerSeat.rankText).toBe("T3 of 8");
    const unranked = rankingsHeroView(team(3, { power_rank: null }), 8, { standingsAvailable: true });
    expect(unranked.powerSeat.rankText).toBe("N/A");
    expect(unranked.powerSeat.fill).toBe(0);
  });

  it("builds the hero from the viewer's ranks", () => {
    const me = team(9, { power_rank: 11, record_label: "6-8" });
    const hero = rankingsHeroView(me, 12, { playoffTeams: 6, weekLabel: "Through week 14" });
    expect(hero.title).toBe("Roster Power #11 of 12");
    expect(hero.subtitle).toBe("Record 6-8 · Standings #9");
    expect(hero.playoffLine).toBe("Playoff line after #6");
    expect(hero.standingsSeat?.note).toBe("through week 14");
    expect(hero.bars.map((b) => [b.label, b.rankText, b.tone])).toEqual([
      ["Long term", "#3", "positive"], ["Draft capital", "#1", "positive"], ["Starters", "#11", "neutral"], ["Bench", "#4", "positive"],
    ]);
    expect(hero.bars[2].fill).toBeGreaterThan(0);
    expect(rankingsHeroView(me, 12, { standingsAvailable: false }).standingsSeat).toBeNull();
  });

  it("shows the top three and the viewer's own row under a gap, then the rest on expand", () => {
    const ordered = orderTeams(teams, "standings");
    const { head, pinned, rest } = topAndYou(ordered, "9");
    expect(head.map((t) => t.roster_id)).toEqual(["1", "2", "3"]);
    expect(pinned?.roster_id).toBe("9");
    expect(rest).toHaveLength(9);
    expect(hasGap(ordered, pinned)).toBe(true);
    expect(hasGap(ordered, topAndYou(ordered, "4").pinned)).toBe(false);
    expect(topAndYou(ordered, "2").pinned).toBeNull();
    expect(seeAllTeamsLabel(12, false)).toBe("See all 12 teams");
    expect(seeAllTeamsLabel(12, true)).toBe("Show fewer");
    expect(moreTeamsLabel(12)).toBe("9 more");
  });

  it("words a row per view with no em-dash", () => {
    const standings = rankingsRowView(teams[0], "standings", 12, "1");
    expect(standings).toMatchObject({ rankText: "#1", metric: "11-1", metricLabel: "record", mine: true, tone: "positive" });
    expect(standings.sub).toBe("owner1 · PF 1,000.0");
    const power = rankingsRowView(teams[0], "power", 12, "");
    expect(power.metric).toBe("5,001");
    expect(power.mine).toBe(false);
    for (const text of [standings.sub, power.sub, JSON.stringify(rankingsHeroView(teams[0], 12, { playoffTeams: 6 }))]) expect(text).not.toMatch(/—/);
  });
});
