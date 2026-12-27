import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SkeletonTodayHero } from "@/components/Skeleton";
import { TodayOverview } from "@/components/TodayOverview";
import { BENTO_HERO_HEIGHT, BENTO_HERO_PHONE_HEIGHT } from "@/lib/todayBento";
import { buildTodayOverview, type TodayOverviewInput } from "@/lib/todayOverview";

function input(over: Partial<TodayOverviewInput> = {}): TodayOverviewInput {
  return {
    lineup: { known: true, swaps: [], openSlots: 0 },
    waiver: { decision: null, bid: null },
    trade: { idea: null, ideasLoading: false, tradeWindow: null },
    news: { items: [], nowMs: 0 },
    nextWeek: { currentWeek: 8, byes: [] },
    playoffs: { standing: null },
    decisions: [],
    ...over,
  };
}
const props = { leagueId: "L", leagueName: "League", userId: "u", tradeHref: "/trade-hub/L" };

describe("Today lists (no tiles, no cards)", () => {
  const adder = { id: "w1", name: "Jo Add", position: "WR", team: "KC", tier: null, injuryStatus: null, note: null, stat: null };
  const dropper = { id: "d1", name: "Dan Drop", position: "RB", team: "DAL", tier: null, injuryStatus: null, note: null, stat: null };
  const trade = { title: "Get a QB", send: [{ id: "a", name: "R. Walsh", position: "WR", team: null, tier: null, isPick: false }], receive: [{ id: "q1", name: "C. Murray", position: "QB", team: "AZ", tier: null, isPick: false }], gain: 450, partner: "Team Iron" };
  const busy = () => buildTodayOverview(input({ waiver: { decision: { title: "Add Jo Add", summary: "Backup to an injured starter", players: [adder], drop: dropper }, bid: "Bid $4\u2013$7" }, trade: { idea: trade, ideasLoading: false, tradeWindow: { trade_deadline_week: 12, current_week: 8, trade_deadline_passed: false } } }));

  it("lists the waiver add (money-green bid) and the trade (value) as rows of ONE plain list at every width, with no tile grid", () => {
    render(<TodayOverview overview={busy()} {...props} />);
    const group = screen.getByTestId("today-also");
    expect(group.className).not.toContain("lg:hidden");
    expect(group.querySelector(".plain-list")).not.toBeNull();
    expect(group.innerHTML).not.toContain("glass-surface");
    const rows = within(group).getAllByTestId("today-also-row");
    expect(rows.map((r) => r.getAttribute("data-also-key"))).toEqual(["waivers", "trades"]);
    expect(rows[0]).toHaveTextContent("Add J. Add");
    const bid = within(rows[0]).getByTestId("today-also-chip");
    expect(bid).toHaveTextContent("Bid $4\u2013$7");
    expect(bid.outerHTML).toContain("var(--color-money)");
    expect(within(rows[1]).getByTestId("today-also-chip")).toHaveTextContent("450");
    expect(screen.queryByTestId("overview-rows")).toBeNull();
    expect(screen.queryByTestId("tile-category-icon")).toBeNull();
    const more = screen.getByTestId("today-more");
    expect(within(more).getAllByTestId("today-more-row").map((r) => r.getAttribute("data-also-key"))).toEqual(["playoffs", "nextWeek"]);
  });

  it("headings use the normal text colour, never the accent", () => {
    render(<TodayOverview overview={busy()} {...props} />);
    for (const id of ["today-also-heading", "today-more-heading"]) {
      const style = document.getElementById(id)!.getAttribute("style") ?? "";
      expect(style).toContain("--color-text-primary");
      expect(style).not.toContain("--color-accent");
    }
  });

  it("a tap opens the row's panel: the reason, the cut with its face, and the one action", () => {
    render(<TodayOverview overview={busy()} {...props} />);
    const toggle = screen.getByTestId("today-also-waivers-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const panel = screen.getByTestId("today-also-waivers-panel");
    expect(within(panel).getByTestId("overview-drop")).toHaveTextContent("D. Drop");
    expect(within(panel).getByTestId("overview-primary")).toBeTruthy();
  });

  it("the hero's own action is not drawn again: a waiver hero drops the waiver row", () => {
    render(<TodayOverview overview={busy()} {...props} heroKind="waiver" />);
    expect(within(screen.getByTestId("today-also")).getAllByTestId("today-also-row").map((r) => r.getAttribute("data-also-key"))).toEqual(["trades"]);
  });

  it("rows with nothing to do stay reachable as plain lines: an unavailable row says why, with no made-up figure", () => {
    render(<TodayOverview overview={buildTodayOverview(input({ playoffs: { standing: null }, lineup: { known: false, unavailableReason: "Reading your lineup", swaps: [], openSlots: 0 } }))} {...props} />);
    expect(screen.queryByTestId("today-also")).toBeNull();
    const lineup = screen.getByTestId("overview-lineup");
    expect(lineup).toHaveTextContent("Reading your lineup");
    expect(within(screen.getByTestId("today-more")).getAllByTestId("today-more-row")[0]).toHaveTextContent("Standings not available yet");
    expect(screen.queryByTestId("overview-big")).toBeNull();
  });

  it("handled rows are listed here only when no hero or All clear section carries them", () => {
    const { unmount } = render(<TodayOverview overview={buildTodayOverview(input())} {...props} />);
    expect(screen.queryByTestId("overview-lineup")).toBeNull();
    unmount();
    render(<TodayOverview overview={buildTodayOverview(input())} {...props} showHandled />);
    expect(screen.getByTestId("overview-lineup")).toHaveTextContent("All starters active");
  });

  it("the sample league draws no faces (made-up players have no photo)", () => {
    const { unmount } = render(<TodayOverview overview={busy()} {...props} />);
    expect(screen.getAllByTestId("overview-faces").length).toBeGreaterThan(0);
    unmount();
    render(<TodayOverview overview={busy()} {...props} sample />);
    expect(screen.queryAllByTestId("overview-faces")).toEqual([]);
  });

  it("the hero skeleton holds the loaded hero's phone height, and the desktop floor", () => {
    render(<SkeletonTodayHero />);
    const el = screen.getByTestId("skeleton-today-hero");
    expect(el.style.height).toBe(`${BENTO_HERO_PHONE_HEIGHT}px`);
    expect(el.style.getPropertyValue("--hero-min-height")).toBe(`${BENTO_HERO_HEIGHT}px`);
  });

  it("the loading skeleton holds the list's place", () => {
    render(<TodayOverview overview={buildTodayOverview(input())} {...props} pending />);
    expect(screen.getByTestId("today-overview-loading")).toBeTruthy();
    expect(screen.getByTestId("skeleton-also-today")).toBeTruthy();
  });

  it("the arrows and marks are shared icons, not typed glyphs", () => {
    render(<TodayOverview overview={busy()} {...props} />);
    const text = document.body.textContent ?? "";
    for (const g of ["\u2713", "\u25BC", "\u2192", "\u21C4", "\u203A"]) expect(text).not.toContain(g);
  });
});

describe("Today quiet reason", () => {
  it("says the server's quiet_reason once when no tile needs you, and never when something needs you or no reason came", () => {
    const quiet = buildTodayOverview(input());
    const { unmount } = render(<TodayOverview overview={quiet} {...props} quietReason="Nothing needs you before kickoff." />);
    expect(screen.getByTestId("overview-quiet-reason")).toHaveTextContent("Nothing needs you before kickoff.");
    unmount();
    const { unmount: again } = render(<TodayOverview overview={quiet} {...props} quietReason="" />);
    expect(screen.queryByTestId("overview-quiet-reason")).toBeNull();
    again();
    const decision = { title: "Add", summary: "Backup to an injured starter", players: [{ id: "w1", name: "Tanner McKee", position: "QB", team: "PHI", tier: null, injuryStatus: null, note: null, stat: null }], drop: null };
    render(<TodayOverview overview={buildTodayOverview(input({ waiver: { decision, bid: "Bid $4" } }))} {...props} quietReason="Nothing needs you before kickoff." />);
    expect(screen.queryByTestId("overview-quiet-reason")).toBeNull();
  });
});
