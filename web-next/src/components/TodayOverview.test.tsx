import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SkeletonBentoGrid, SkeletonTodayHero } from "@/components/Skeleton";
import { TodayOverview } from "@/components/TodayOverview";
import { BENTO_HERO_HEIGHT, BENTO_SLOTS, bentoHeight } from "@/lib/todayBento";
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

describe("Today bento tiles", () => {
  it("the loading skeleton has the loaded tiles' slots, spans and fixed heights (no layout jump)", () => {
    const skeleton = render(<TodayOverview overview={buildTodayOverview(input())} {...props} pending />);
    const skel = within(screen.getByTestId("skeleton-bento"));
    const skeletonTiles = BENTO_SLOTS.map((s) => skel.getByTestId(`skeleton-tile-${s.key}`));
    skeleton.unmount();
    const loaded = render(<TodayOverview overview={buildTodayOverview(input())} {...props} />);
    const grid = within(screen.getByTestId("overview-rows"));
    const loadedTiles = BENTO_SLOTS.map((s) => grid.getByTestId(`overview-${s.key}`));
    expect(loadedTiles).toHaveLength(skeletonTiles.length);
    BENTO_SLOTS.forEach((slot, i) => {
      for (const tile of [skeletonTiles[i], loadedTiles[i]]) {
        expect(tile.getAttribute("data-tile-span")).toBe(String(slot.span));
        expect(tile.style.height).toBe(`${bentoHeight(slot.span)}px`);
      }
    });
    // Same container grid in both states.
    expect(screen.getByTestId("overview-rows").className).toBe("grid grid-cols-2");
    loaded.unmount();
    expect(render(<SkeletonBentoGrid />).getByTestId("skeleton-bento").className).toBe("grid grid-cols-2");
  });

  it("the hero skeleton is the loaded hero's fixed height", () => {
    render(<SkeletonTodayHero />);
    expect(screen.getByTestId("skeleton-today-hero").style.height).toBe(`${BENTO_HERO_HEIGHT}px`);
  });

  it("draws every tile, in order, with a muted reason (not a made-up figure) when there is no data", () => {
    render(<TodayOverview overview={buildTodayOverview(input({ playoffs: { standing: null }, lineup: { known: false, unavailableReason: "Reading your lineup", swaps: [], openSlots: 0 } }))} {...props} />);
    const keys = Array.from(screen.getByTestId("overview-rows").children).map((el) => el.getAttribute("data-testid"));
    expect(keys).toEqual(["overview-lineup", "overview-playoffs", "overview-waivers", "overview-trades", "overview-news", "overview-nextWeek"]);
    expect(screen.getByTestId("overview-lineup")).toHaveTextContent("Reading your lineup");
    expect(screen.getByTestId("overview-playoffs")).toHaveTextContent("Standings not available yet");
    expect(within(screen.getByTestId("overview-playoffs")).queryByTestId("overview-big")).toBeNull();
    for (const mark of screen.getAllByTestId("overview-state")) expect(mark.getAttribute("data-state")).not.toBe("danger");
  });

  it("a waiver add shows face, name, drop, bid chip, reason and Claim in one tile", () => {
    const decision = { title: "Add", summary: "Backup to an injured starter", players: [{ id: "w1", name: "Tanner McKee", position: "QB", team: "PHI", tier: null, injuryStatus: null, note: null, stat: null }], drop: { id: "d1", name: "Dan Waller", position: "TE", team: "BUF", tier: null, injuryStatus: null, note: null, stat: null } };
    render(<TodayOverview overview={buildTodayOverview(input({ waiver: { decision, bid: "Bid $4–$7" } }))} {...props} />);
    const tile = screen.getByTestId("overview-waivers");
    expect(tile).toHaveTextContent("Tanner McKee");
    expect(tile).toHaveTextContent("QB · PHI");
    expect(tile).toHaveTextContent("Bid $4–$7");
    expect(tile).toHaveTextContent("Backup to an injured starter");
    expect(within(tile).getByTestId("overview-drop")).toHaveTextContent("drop");
    expect(within(tile).getByTestId("overview-primary")).toHaveTextContent("Claim");
    expect(within(tile).getAllByTestId("player-avatar-slot").length).toBeGreaterThanOrEqual(2);
  });
});

describe("Today bento alignment", () => {
  it("every tile header has the same fixed height, and the hero's side columns are equal around the score", async () => {
    render(<TodayOverview overview={buildTodayOverview(input())} {...props} />);
    const heads = BENTO_SLOTS.map((s) => screen.getByTestId(`overview-${s.key}`).firstElementChild as HTMLElement);
    for (const head of heads) expect(head.className).toContain("h-5");
    const { readFileSync } = await import("node:fs");
    const hero = readFileSync(`${__dirname}/TodayMatchupCard.tsx`, "utf8");
    expect(hero).toContain('gridTemplateColumns: "minmax(0, 1fr) auto minmax(0, 1fr)"');
    expect(hero).toContain("[overflow-wrap:anywhere]");
  });
});
