import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { createBeginnerAnalytics } from "./beginnerWeeklyAnalytics";
import {
  BEGINNER_WEEKLY_MAX,
  beginnerWeeklySummary,
  beginnerWeeklyTitle,
  buildBeginnerWeekly,
  showsBeginnerWeekly,
} from "./beginnerWeekly";
import { experienceCopy } from "./experienceCopy";
import { BEGINNER_TERM_KEYS, GLOSSARY } from "./glossary";
import { FANTASY_TERMS } from "./fantasyTerms";
import type { OverviewRow, TodayOverview } from "./todayOverview";

function row(key: OverviewRow["key"], state: OverviewRow["state"], rest: Partial<OverviewRow> = {}): OverviewRow {
  return { key, label: key, state, status: "", note: null, players: [], big: null, caption: null, ring: null, chip: null, reason: null, faces: [], facesMore: 0, give: [], get: [], partner: null, drop: null, swap: null, action: null, details: [], ...rest };
}
const overview = (rows: OverviewRow[]): TodayOverview => ({ rows, overflow: { count: 0, lead: null, leadKind: null } });
const swap = {
  key: "s1",
  out: { id: "1", name: "Tyler Williams", position: "WR", team: "SEA", tier: null },
  status: "OUT",
  reason: "Ruled out this week",
  tone: "danger" as const,
  replacement: { id: "2", name: "Jaxon Vele", position: "WR", team: "SEA", tier: null },
  gain: 1.5,
};
const lineupAct = row("lineup", "act", { status: "1 lineup issue", swap: swap as never });
const lineupOk = row("lineup", "ok", { status: "All starters active", big: "9/9" });
const waiverAct = row("waivers", "act", {
  status: "Add Jordan Smith",
  players: [{ id: "77", name: "Jordan Smith", position: "RB", team: "DAL", tier: null }],
  reason: "Fills a running back need on your roster",
  action: { label: "Claim", target: "waivers", playerId: "77", swap: null, link: null, alertKey: null },
});
const matchup = { week: 7, opponentName: "Team Rocket" };

describe("buildBeginnerWeekly", () => {
  it("builds lineup, waivers and matchup from Today data, in order, each with a one-sentence why", () => {
    const items = buildBeginnerWeekly({ overview: overview([lineupAct, waiverAct]), matchup });
    expect(items.map((i) => i.key)).toEqual(["lineup", "waivers", "matchup"]);
    expect(items[0].title).toBe("Start J. Vele over T. Williams");
    expect(items[0].swap).toBe(swap);
    expect(items[0].player?.name).toBe("Jaxon Vele");
    expect(items[1].title).toBe("Check J. Smith on waivers");
    expect(items[1].playerId).toBe("77");
    expect(items[2].why).toBe("Week 7: you play Team Rocket. See how the two lineups compare.");
    for (const i of items) expect(i.why).not.toMatch(/—|–/);
    expect(items.length).toBeLessThanOrEqual(BEGINNER_WEEKLY_MAX);
  });

  it("confirms a healthy lineup instead of inventing a problem", () => {
    const [item] = buildBeginnerWeekly({ overview: overview([lineupOk]), matchup: null });
    expect(item.title).toBe("Check your lineup is set");
    expect(item.why).toContain("All 9 of your starters are active");
  });

  it("skips items with no data: unknown lineup, no add, pending waivers, no matchup", () => {
    const items = buildBeginnerWeekly({
      overview: overview([row("lineup", "muted", { status: "Reading your lineup" }), row("waivers", "muted", { status: "Checking the waiver board" })]),
      matchup: null,
    });
    expect(items).toEqual([]);
    expect(buildBeginnerWeekly({ overview: null, matchup: null })).toEqual([]);
    expect(buildBeginnerWeekly({ overview: overview([row("waivers", "ok", { status: "No adds worth it" })]), matchup: null })).toEqual([]);
  });

  it("does not show a waiver 'Watch' (muted) or a row without a named player", () => {
    expect(buildBeginnerWeekly({ overview: overview([{ ...waiverAct, state: "muted" }]), matchup: null })).toEqual([]);
    expect(buildBeginnerWeekly({ overview: overview([{ ...waiverAct, players: [] }]), matchup: null })).toEqual([]);
  });

  it("a lineup issue without a swap still says what is true, from the row", () => {
    const [item] = buildBeginnerWeekly({ overview: overview([row("lineup", "act", { status: "2 lineup issues" })]), matchup: null });
    expect(item.title).toBe("Fix your lineup");
    expect(item.why).toContain("2 lineup issues");
  });

  it("never claims three when there are fewer", () => {
    expect(beginnerWeeklyTitle(3)).toBe("Your 3 things this week");
    expect(beginnerWeeklyTitle(2)).toBe("Your things this week");
    expect(beginnerWeeklySummary([])).toEqual([]);
    const items = buildBeginnerWeekly({ overview: null, matchup });
    expect(beginnerWeeklySummary(items)).toEqual(["1 thing", "See your matchup"]);
  });
});

describe("visibility rule", () => {
  it("shows for new_to_fantasy and beginner only; advanced, unanswered and junk hide it", () => {
    expect(showsBeginnerWeekly("new_to_fantasy")).toBe(true);
    expect(showsBeginnerWeekly("beginner")).toBe(true);
    expect(showsBeginnerWeekly("advanced")).toBe(false);
    expect(showsBeginnerWeekly(null)).toBe(false);
    expect(showsBeginnerWeekly(undefined)).toBe(false);
    expect(showsBeginnerWeekly("expert")).toBe(false);
  });

  it("agrees with the existing experience system's isBeginner", () => {
    for (const level of ["new_to_fantasy", "beginner", "advanced", null] as const) {
      expect(showsBeginnerWeekly(level)).toBe(experienceCopy(level).isBeginner);
    }
  });
});

describe("beginner glossary", () => {
  it("has 10 to 15 terms, each with a label and a one-line definition", () => {
    expect(BEGINNER_TERM_KEYS.length).toBeGreaterThanOrEqual(10);
    expect(BEGINNER_TERM_KEYS.length).toBeLessThanOrEqual(15);
    for (const key of BEGINNER_TERM_KEYS) {
      const entry = GLOSSARY[key];
      expect(entry.label.length).toBeGreaterThan(0);
      expect(entry.definition.trim().endsWith(".")).toBe(true);
      expect(entry.definition).not.toMatch(/—|–/);
    }
  });

  it("covers the named core terms", () => {
    for (const key of ["rosterSpots", "flex", "waivers", "faab", "byeWeek", "bench", "pointsPerReception", "playoffs", "trade", "draftPick", "starter", "injuryDesignations"] as const) {
      expect(BEGINNER_TERM_KEYS).toContain(key);
    }
  });

  it("is neutral: no advice or strategy words, no red verdict language", () => {
    for (const t of Object.values(FANTASY_TERMS)) expect(t.definition).not.toMatch(/\b(should|best|always|never|must|bad|terrible)\b/i);
  });

  it("lives in the one shared GLOSSARY and reuses the existing FAAB text", () => {
    expect(GLOSSARY.faab.definition).toMatch(/Free Agent Acquisition Budget/);
    expect(GLOSSARY.flex).toBe(FANTASY_TERMS.flex);
  });
});

describe("twin identity", () => {
  it("web and mobile copies of the new libs are byte-identical", () => {
    const here = path.join(__dirname);
    const mobile = path.join(__dirname, "../../../mobile/src/lib");
    for (const f of ["beginnerWeekly.ts", "beginnerWeeklyAnalytics.ts", "fantasyTerms.ts", "beginnerAnalytics.ts"]) {
      expect(readFileSync(path.join(here, f), "utf8")).toBe(readFileSync(path.join(mobile, f), "utf8"));
    }
  });
});

describe("analytics sends", () => {
  it("viewed once per distinct set, item_tapped and term_help carry fixed ids only", () => {
    const track = vi.fn();
    const a = createBeginnerAnalytics(track);
    a.trackWeeklyViewed([]);
    a.trackWeeklyViewed(["lineup", "matchup"]);
    a.trackWeeklyViewed(["lineup", "matchup"]);
    a.trackWeeklyViewed(["lineup", "waivers", "matchup"]);
    a.trackWeeklyItemTapped("waivers");
    a.trackWeeklyItemTapped("");
    a.trackTermHelpOpened(["flex", "bench"]);
    a.trackTermHelpOpened([]);
    expect(track.mock.calls).toEqual([
      ["beginner_weekly", "viewed", { props: { item_kind: "lineup,matchup" } }],
      ["beginner_weekly", "viewed", { props: { item_kind: "lineup,waivers,matchup" } }],
      ["beginner_weekly", "item_tapped", { props: { item_kind: "waivers" } }],
      ["term_help", "opened", { props: { item_kind: "flex,bench" } }],
    ]);
  });
});
