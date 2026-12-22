import { describe, expect, it } from "vitest";

import type { BriefingItem, ThisWeek, ThisWeekRow } from "@/lib/api";
import { buildTodayPlan, isWaiverDay, todayTitle } from "./todayPlan";

const row = (key: ThisWeekRow["key"], over: Partial<ThisWeekRow> = {}): ThisWeekRow => ({
  key, status: "S", tone: "neutral", headline: key, why: "w", cta_label: "go", route: "matchup", player_id: "", ...over,
});
const wk = (rows: ThisWeekRow[]): ThisWeek => ({ mode: "in_season", week: 3, rows, next_action: null });
const card = (over: Partial<BriefingItem> = {}) =>
  ({ category: "top_priority", headline: "H", destination: "my_team", route_player_id: "", ...over }) as BriefingItem;
const SUN = new Date(2026, 9, 25, 12);
const WED = new Date(2026, 9, 21, 12);
const keys = (p: ReturnType<typeof buildTodayPlan>) => p.today.map((e) => (e.kind === "row" ? e.row.key : "card"));

describe("buildTodayPlan", () => {
  it("game day: lineup today, waiver and trade later", () => {
    const p = buildTodayPlan(wk([row("lineup"), row("waiver"), row("trade")]), [], SUN);
    expect(keys(p)).toEqual(["lineup"]);
    expect(p.later.map((r) => r.key)).toEqual(["waiver", "trade"]);
  });

  it("waiver day: waiver today, healthy lineup later, risk lineup still first", () => {
    expect(keys(buildTodayPlan(wk([row("lineup"), row("waiver")]), [], WED))).toEqual(["waiver"]);
    const r = buildTodayPlan(wk([row("lineup", { tone: "risk" }), row("waiver")]), [card()], WED);
    expect(keys(r)).toEqual(["lineup", "card", "waiver"]);
  });

  it("dedupes trade card vs row and waiver row vs waiver card; ignores non top-priority", () => {
    const trade = row("trade", { status: "Idea", headline: "Idea X" });
    const p = buildTodayPlan(
      wk([trade, row("waiver", { player_id: "9" })]),
      [card({ headline: "Idea X" }), card({ headline: "Add", destination: "waivers", route_player_id: "9" }), card({ category: "watch", headline: "W" })],
      WED,
    );
    expect(p.dropped.items).toHaveLength(1);
    expect(p.dropped.rows.map((r) => r.key)).toEqual(["waiver"]);
    expect(p.today.filter((e) => e.kind === "card")).toHaveLength(1);
  });

  it("empty and title", () => {
    expect(buildTodayPlan(null, [], SUN).isEmpty).toBe(true);
    expect(todayTitle(wk([]))).toBe("This week · Wk 3");
    expect(todayTitle(null)).toBe("This week");
  });
});

describe("league-aware waiver day", () => {
  const MON = new Date(2026, 9, 26, 12);
  const THU = new Date(2026, 9, 22, 12);
  it("falls back to Tuesday and Wednesday without a league day", () => {
    expect([SUN, MON, WED].map((d) => isWaiverDay(d))).toEqual([false, false, true]);
    expect(isWaiverDay(new Date(2026, 9, 20, 12), null)).toBe(true);
  });
  it("uses the league's waiver day (Sleeper Monday = 0) and the day before it", () => {
    expect(isWaiverDay(THU, 3)).toBe(true); // clears Thursday
    expect(isWaiverDay(WED, 3)).toBe(true); // eve of the clear
    expect(isWaiverDay(new Date(2026, 9, 20, 12), 3)).toBe(false); // Tuesday is no longer a waiver day
    expect(isWaiverDay(SUN, 6)).toBe(true); // Sunday clear wraps from Saturday
    expect(isWaiverDay(MON, 6)).toBe(false);
    expect(isWaiverDay(WED, 9)).toBe(true); // out of range falls back to Tue/Wed
  });
  it("moves the waiver row into today on the league's day", () => {
    const week: ThisWeek = { ...wk([row("lineup"), row("waiver")]), waiver_day_of_week: 3 };
    expect(keys(buildTodayPlan(week, [], THU))).toEqual(["waiver"]);
    expect(keys(buildTodayPlan({ ...week, waiver_day_of_week: 0 }, [], THU))).toEqual(["lineup"]);
  });
});
