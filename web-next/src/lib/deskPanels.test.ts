import { describe, expect, it } from "vitest";

import { deskPanel, deskPanels } from "./deskPanels";
import { defaultDeskLayout, moveSection, toggleSection } from "./deskSections";

const rec = { record_label: "6-2", wins: 6, losses: 2, ties: 0, standing_rank: 3, team_count: 12, standings_available: true };
const win = { league_id: "a", league_name: "Sunday Regulars", record: rec, matchup: { status: "live", result: "winning", points: 57.7, opponent_points: 49, opponent_name: "R" } };
const lose = { league_id: "b", league_name: "Work League", record: rec, matchup: { status: "live", result: "losing", points: 41.2, opponent_points: 60.8, opponent_name: "M" } };
const g = (...leagues: object[]) => ({ leagues }) as never;
const ids = (list: Array<{ id: string }>) => list.map((p) => p.id);

describe("deskPanels", () => {
  it("Leagues says how many are winning, from the glance only", () => {
    const p = deskPanel("league_scores", g(win, lose, { league_id: "c", league_name: "Family", record: rec }), "advanced");
    expect(p).toMatchObject({ title: "Leagues", fact: "1 of 3", line: "winning" });
  });
  it("before kickoff the fact is the kickoff time, never 0 or 0.0", () => {
    const soon = { league_id: "k", league_name: "Family", record: rec, matchup: { status: "pregame", next_kickoff_at: "2026-09-13T00:20:00Z" } };
    const p = deskPanel("league_scores", g(soon), "advanced", { timeZone: "UTC" });
    expect(p?.fact).toMatch(/\d:\d\d/);
    expect(p?.fact).not.toContain("0.0");
  });
  it("a panel with no real data is left out; nothing is a zero for not loaded", () => {
    expect(deskPanel("needs_attention", g(win), "advanced")).toBeNull();
    expect(deskPanel("players_on_now", g(win), "advanced")).toBeNull();
    expect(deskPanel("trade_ideas", g(win), "advanced")).toBeNull();
    expect(deskPanel("waiver_targets", g(win), "advanced")).toBeNull();
    expect(deskPanel("news", g(win), "advanced")).toBeNull();
    expect(deskPanel("league_scores", null, "advanced")).toBeNull();
    for (const p of deskPanels(g(win), defaultDeskLayout(), "advanced")) expect(p.fact).not.toBe("0");
  });
  it("one trade idea shows the idea itself as the fact", () => {
    const t = { ...win, trade: { headline: "J. Cook for C. Lamb", partner_team_name: "X" } };
    expect(deskPanel("trade_ideas", g(t), "advanced")).toMatchObject({ title: "Trades", fact: "J. Cook for C. Lamb" });
  });
  it("advanced order is Leagues, Needs attention, Playing now, Trades, Waivers, News; beginner is My score, To do, Playing now, Learn", () => {
    const rich = {
      ...win,
      action: { kind: "lineup", headline: "Check Matchup", why: "w", route: "matchup", player_id: "p1" },
      lineup: { set: false },
      playing_today: [{ player_id: "p9", name: "J. Allen", position: "QB", team: "BUF", status: "live", kickoff_at: null }],
      trade: { headline: "J. Cook for C. Lamb", partner_team_name: "X" },
      waiver: { player_id: "w1", name: "Brock Bowers", position: "TE", team: "LV", reason: "r" },
      news: { news_count: 2, injury_count: 1 },
    };
    expect(ids(deskPanels(g(rich), defaultDeskLayout(), "advanced"))).toEqual(["league_scores", "needs_attention", "players_on_now", "trade_ideas", "waiver_targets", "news"]);
    expect(ids(deskPanels(g(rich), defaultDeskLayout(), "beginner"))).toEqual(["my_score", "needs_attention", "players_on_now", "learn"]);
    expect(deskPanels(g(rich), defaultDeskLayout(), "beginner")[1].title).toBe("To do");
  });
  it("on/off and order come from the saved layout", () => {
    const rich = { ...win, action: { kind: "lineup", headline: "x", why: "w", route: "matchup", player_id: "p1" } };
    const off = toggleSection(defaultDeskLayout(), "league_scores", false, 1);
    expect(ids(deskPanels(g(rich), off, "advanced"))).toEqual(["needs_attention"]);
    const moved = moveSection(defaultDeskLayout(), "needs_attention", -1, 2, "advanced");
    expect(ids(deskPanels(g(rich), moved, "advanced"))).toEqual(["needs_attention", "league_scores"]);
  });
});
