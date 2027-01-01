import { describe, expect, it } from "vitest";

import { buildSwitcher, EMPTY_SWITCHER_SOURCES, switcherStandingLine } from "./placeSwitcher.ts";
import { standingsFromSnapshot } from "./switcherStandings";

const row = (league: Record<string, unknown>) => ({ at: 1, data: { league } as never });

describe("switcher standings", () => {
  it("reads record and roster power from the saved snapshot only", () => {
    const s = standingsFromSnapshot({
      index: {} as never,
      rows: {
        L1: row({ wins: 7, losses: 3, ties: 0, power_rank: 2, power_rank_tied: false }),
        L2: row({ wins: 5, losses: 4, ties: 1, power_rank: 4, power_rank_tied: true }),
        L3: row({ wins: null, losses: null, power_rank: null }),
        L4: row({ wins: 0, losses: 0, power_rank: null }),
      },
    });
    expect(s.L1).toEqual({ record: "7-3", place: "roster power #2" });
    expect(s.L2).toEqual({ record: "5-4-1", place: "roster power T4" });
    expect(s.L3).toBeUndefined();
    expect(s.L4).toEqual({ record: "0-0", place: null });
    expect(standingsFromSnapshot(null)).toEqual({});
  });

  it("builds the line from whatever is known and is null for nothing", () => {
    expect(switcherStandingLine({ record: "7-3", place: "2nd of 12" })).toBe("7-3, 2nd of 12");
    expect(switcherStandingLine({ record: "7-3", place: null })).toBe("7-3");
    expect(switcherStandingLine({ record: null, place: null })).toBeNull();
    expect(switcherStandingLine(undefined)).toBeNull();
  });

  it("shows it on every row it has, the current league included, and keeps the old line elsewhere", () => {
    const base = { leagues: [{ league_id: "L1", league_name: "One", teams: 12 }, { league_id: "L2", league_name: "Two", teams: 10 }], sources: EMPTY_SWITCHER_SOURCES, query: "", sport: null };
    const place = { kind: "league", leagueId: "L1", leagueName: "One" } as const;
    const withIt = buildSwitcher({ ...base, place, currentLine: "Dynasty, 12 teams", standings: { L1: { record: "7-3", place: "2nd of 12" } } });
    expect(withIt.real.find((r) => r.title === "One")?.line).toBe("7-3, 2nd of 12");
    expect(withIt.real.find((r) => r.title === "Two")?.line).toBe("10 teams");
    const without = buildSwitcher({ ...base, place, currentLine: "Dynasty, 12 teams" });
    expect(without.real.find((r) => r.title === "One")?.line).toBe("Dynasty, 12 teams");
  });
});
