import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SkeletonBentoGrid, SkeletonTodayHero } from "@/components/Skeleton";
import { TodayOverview, actionHref } from "@/components/TodayOverview";
import { BENTO_HERO_HEIGHT, BENTO_HERO_PHONE_HEIGHT, BENTO_SLOTS, bentoMinHeight } from "@/lib/todayBento";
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
  it("the loading skeleton has the loaded tiles' slots, spans and minimum heights (no layout jump)", () => {
    const skeleton = render(<TodayOverview overview={buildTodayOverview(input())} {...props} pending />);
    const skel = within(screen.getByTestId("skeleton-bento"));
    const skeletonTiles = BENTO_SLOTS.map((s) => skel.getByTestId(`skeleton-tile-${s.key}`));
    skeleton.unmount();
    const loaded = render(<TodayOverview overview={buildTodayOverview(input())} {...props} />);
    const grid = within(screen.getByTestId("overview-rows"));
    const loadedTiles = BENTO_SLOTS.map((s) => grid.getByTestId(`overview-${s.key}`));
    expect(loadedTiles).toHaveLength(skeletonTiles.length);
    BENTO_SLOTS.forEach((slot, i) => {
      // The skeleton is only ever the loading mode: the full heights.
      expect(skeletonTiles[i].getAttribute("data-tile-span")).toBe(String(slot.span));
      expect(skeletonTiles[i].style.minHeight).toBe(`${bentoMinHeight(slot.span, "loading")}px`);
      expect(skeletonTiles[i].style.height).toBe("");
      expect(loadedTiles[i].getAttribute("data-tile-span")).toBe(String(slot.span));
    });
    // Same container grid in both states.
    expect(screen.getByTestId("overview-rows").className).toBe("bento-rows grid grid-cols-2");
    loaded.unmount();
    expect(render(<SkeletonBentoGrid />).getByTestId("skeleton-bento").className).toBe("bento-rows grid grid-cols-2");
  });

  it("a tile with content keeps the loading minimum (no jump) and sizes to its content; a quiet one collapses, centred with a status icon", () => {
    const standing = { record: "6-4", place: "3rd of 12", playoffStatus: null, powerRank: 3, playoffOdds: "82%", projectedRecord: null, tone: "neutral" as const };
    render(<TodayOverview overview={buildTodayOverview(input({ playoffs: { standing }, nextWeek: { currentWeek: null, byes: [] } }))} {...props} />);
    const full = screen.getByTestId("overview-playoffs");
    expect(full.getAttribute("data-tile-mode")).toBe("full");
    expect(full.style.minHeight).toBe(`${bentoMinHeight(1, "loading")}px`);
    expect(full.style.height).toBe("");
    const quietHalf = screen.getByTestId("overview-nextWeek");
    expect(quietHalf.getAttribute("data-tile-mode")).toBe("quiet");
    expect(quietHalf.style.height).toBe("");
    expect(quietHalf.style.minHeight).toBe(`${bentoMinHeight(1, "quiet")}px`);
    expect(within(quietHalf).getByTestId("tile-quiet-icon")).toBeTruthy();
    expect(quietHalf.querySelector(".justify-center")).not.toBeNull();
    const quietWide = screen.getByTestId("overview-waivers");
    expect(quietWide.getAttribute("data-tile-mode")).toBe("quiet");
    expect(quietWide.style.minHeight).toBe(`${bentoMinHeight(2, "quiet")}px`);
    expect(bentoMinHeight(2, "quiet")).toBeLessThan(bentoMinHeight(2, "full"));
    expect(within(quietWide).getByTestId("overview-status")).toHaveTextContent("No adds worth it");
  });

  it("the hero skeleton holds the loaded hero's phone height, and the desktop floor", () => {
    render(<SkeletonTodayHero />);
    const el = screen.getByTestId("skeleton-today-hero");
    expect(el.style.height).toBe(`${BENTO_HERO_PHONE_HEIGHT}px`);
    expect(el.style.getPropertyValue("--hero-min-height")).toBe(`${BENTO_HERO_HEIGHT}px`);
  });

  it("draws every tile, in order, with a muted reason (not a made-up figure) when there is no data", () => {
    render(<TodayOverview overview={buildTodayOverview(input({ playoffs: { standing: null }, lineup: { known: false, unavailableReason: "Reading your lineup", swaps: [], openSlots: 0 } }))} {...props} />);
    // Quiet wide tiles sit together in one glass card (overview-status-rows); read the tiles in DOM order through it.
    const keys = Array.from(screen.getByTestId("overview-rows").children).flatMap((el) => (el.getAttribute("data-testid") === "overview-status-rows" ? Array.from(el.children) : [el])).map((el) => el.getAttribute("data-testid"));
    expect(keys).toEqual(["overview-lineup", "overview-waivers", "overview-trades", "overview-playoffs", "overview-nextWeek", "overview-news"]);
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

describe("waiver tile verdict and reason", () => {
  const herbert = { title: "Add", summary: "Elite value on the wire, but no roster need today", players: [{ id: "h1", name: "Justin Herbert", position: "QB", team: "LAC", tier: null, injuryStatus: null, note: null, stat: null }], drop: null };
  it.each([
    ["Stash", "Stash", "Waiver stash"],
    ["Watch", "View", "Waiver watch"],
    ["Add", "Claim", "Waiver add"],
  ] as const)("a %s verdict gets the %s button, never Claim for a Stash", (verdict, button, status) => {
    render(<TodayOverview overview={buildTodayOverview(input({ waiver: { decision: herbert, bid: null, verdict } }))} {...props} />);
    const tile = screen.getByTestId("overview-waivers");
    expect(within(tile).getByTestId("overview-primary")).toHaveTextContent(button);
    expect(tile).toHaveTextContent(status);
  });
  it("shows the whole reason: no line clamp and no ellipsis", () => {
    render(<TodayOverview overview={buildTodayOverview(input({ waiver: { decision: herbert, bid: null, verdict: "Stash" } }))} {...props} />);
    const reason = within(screen.getByTestId("overview-waivers")).getByTestId("overview-reason");
    expect(reason.className).not.toContain("line-clamp");
    expect(reason.className).not.toContain("truncate");
  });
});

describe("Today tiles never clip and never say a thing twice", () => {
  const swap = {
    key: "swap-1",
    out: { id: "o1", name: "Tyler Williams", position: "WR", team: "KC", tier: null },
    status: "OUT",
    reason: "",
    tone: "neutral" as const,
    replacement: { id: "r1", name: "Jake Vele", position: "WR", team: "SEA", tier: null },
    gain: 1.5,
  };
  const idea = { title: "Trade with King Titus", partner: "King Titus", send: [{ id: "s1", name: "A Sender", position: "RB", team: "DAL", tier: null, isPick: false }], receive: [{ id: "g1", name: "B Getter", position: "WR", team: "MIA", tier: null, isPick: false }], gain: 118 } as never;
  const news = { items: [{ matched_player_id: "n1", matched_player: "Joe Mixon", roster_relationship: "roster", title: "Seahawks To Sign RB Joe Mixon After Workout Tuesday Afternoon Report", published_ts: 1, read: false } as never], nowMs: 3_240_000 };

  it("no tile is a fixed height or clips its content (min-height only, no overflow-hidden)", () => {
    render(<TodayOverview overview={buildTodayOverview(input({ lineup: { known: true, swaps: [swap as never], openSlots: 0 }, news }))} {...props} />);
    for (const slot of BENTO_SLOTS) {
      const tile = screen.getByTestId(`overview-${slot.key}`);
      expect(tile.style.height).toBe("");
      expect(tile.style.minHeight).not.toBe("");
      expect(tile.className).not.toContain("overflow-hidden");
    }
  });

  it("one lineup issue is told once: the swap, never a figure + caption + chip repeating it", () => {
    render(<TodayOverview overview={buildTodayOverview(input({ lineup: { known: true, swaps: [swap as never], openSlots: 0 } }))} {...props} />);
    const tile = screen.getByTestId("overview-lineup");
    // The swap reads OUT face -> IN face, names and the gain on one row with Fix.
    expect(within(tile).getByTestId("overview-swap")).toHaveTextContent("Williams \u2192 Vele");
    expect(within(tile).getByTestId("overview-swap-gain")).toHaveTextContent("+1.5 pts");
    expect(within(within(tile).getByTestId("overview-swap-faces")).getAllByTestId("player-avatar-slot")).toHaveLength(2);
    expect(within(tile).queryByTestId("overview-see-all-issues")).toBeNull();
    expect(tile.getAttribute("data-tile-span")).toBe("2");
    expect(within(tile).queryByTestId("overview-status-chip")).toBeNull();
    expect(within(tile).queryByTestId("overview-big")).toBeNull();
    expect((tile.textContent ?? "").toLowerCase().match(/issue/g)).toBeNull();
    expect(within(tile).getByTestId("overview-primary")).toHaveTextContent("Fix");
  });

  it("several lineup issues lead with the count and still show the first swap", () => {
    const second = { ...swap, key: "swap-2", out: { ...swap.out, id: "o2", name: "Sam Jones" } };
    render(<TodayOverview overview={buildTodayOverview(input({ lineup: { known: true, swaps: [swap as never, second as never], openSlots: 0 } }))} {...props} />);
    const tile = screen.getByTestId("overview-lineup");
    expect(within(tile).getByTestId("overview-big")).toHaveTextContent("2 to fix");
    expect(within(tile).getByTestId("overview-swap")).toHaveTextContent("Williams \u2192 Vele");
    expect(within(tile).getByTestId("overview-see-all-issues")).toHaveTextContent("see all");
    expect(within(tile).getByTestId("overview-primary")).toHaveTextContent("Fix");
  });

  it("a fine lineup reads 6/6 starters active with Set and a compact face stack, wide", () => {
    const roster = Array.from({ length: 6 }, (_, i) => ({ player_id: `p${i}`, name: `Player ${i}`, position: "WR", team: "KC", tier: null }));
    render(<TodayOverview overview={buildTodayOverview(input({ lineup: { known: true, swaps: [], openSlots: 0, roster } }))} {...props} />);
    const tile = screen.getByTestId("overview-lineup");
    expect(tile.getAttribute("data-tile-span")).toBe("2");
    expect(within(tile).getByTestId("overview-big")).toHaveTextContent("6/6");
    expect(tile).toHaveTextContent("starters active");
    expect(within(tile).getByTestId("overview-status-chip")).toHaveTextContent("Set");
    expect(within(tile).getByTestId("overview-faces")).toBeTruthy();
  });

  it("the phone packs 2 columns with no orphan: wide, wide, wide, half + half, wide", () => {
    expect(BENTO_SLOTS.map((s) => `${s.key}:${s.span}`)).toEqual(["lineup:2", "waivers:2", "trades:2", "playoffs:1", "nextWeek:1", "news:2"]);
    let col = 0;
    for (const s of BENTO_SLOTS) {
      expect(s.span === 2 ? col === 0 : true).toBe(true);
      col = (col + s.span) % 2;
    }
    expect(col).toBe(0);
  });

  it("a categorised tile has no coloured status dot (screen-reader name only) and the news headline breaks at a word", () => {
    render(<TodayOverview overview={buildTodayOverview(input({ news }))} {...props} />);
    for (const mark of screen.getAllByTestId("overview-state")) expect(mark.className).toContain("sr-only");
    const text = within(screen.getByTestId("overview-news")).getByTestId("overview-status").textContent ?? "";
    expect(text.endsWith("\u2026")).toBe(true);
    expect(text).toMatch(/\s?\S+\u2026$/);
    expect(text.slice(0, -1).trim().split(" ").every((w) => "Seahawks To Sign RB Joe Mixon After Workout Tuesday Afternoon Report".split(" ").includes(w))).toBe(true);
  });
});

describe("Today bento alignment", () => {
  it("every tile header has the same fixed height, and the hero's side columns are equal around the score", async () => {
    render(<TodayOverview overview={buildTodayOverview(input())} {...props} />);
    // Module 5: the 36px icon tile makes a tile header h-9; a quiet wide tile is a status row of at least 64px instead.
    for (const s of BENTO_SLOTS) {
      const tile = screen.getByTestId(`overview-${s.key}`);
      if (tile.classList.contains("tile-row")) expect(tile.style.minHeight).toBe("64px");
      else expect((tile.firstElementChild as HTMLElement).className).toContain("h-9");
    }
    const { readFileSync } = await import("node:fs");
    // Module 6: the hero is the shared score card (two equal halves, crest at the outer edge, score toward the middle). Names wrap
    // at word boundaries only ("Exampl / e / Eagles" was overflow-wrap:anywhere); break-word splits a word only when one word
    // alone is wider than the column.
    const card = readFileSync(`${__dirname}/ui/ScoreCard.tsx`, "utf8");
    expect(card).toContain("grid grid-cols-2");
    expect(card).toContain("[overflow-wrap:break-word]");
    expect(card).not.toContain("[overflow-wrap:anywhere]");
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

describe("Today phone: Also today rows", () => {
  const adder = { id: "w1", name: "Jo Add", position: "WR", team: "KC", tier: null, injuryStatus: null, note: null, stat: null };
  const dropper = { id: "d1", name: "Dan Drop", position: "RB", team: "DAL", tier: null, injuryStatus: null, note: null, stat: null };
  const trade = { title: "Get a QB", send: [{ id: "a", name: "R. Walsh", position: "WR", team: null, tier: null, isPick: false }], receive: [{ id: "q1", name: "C. Murray", position: "QB", team: "AZ", tier: null, isPick: false }], gain: 450, partner: "Team Iron" };
  const busy = () => buildTodayOverview(input({ waiver: { decision: { title: "Add Jo Add", summary: "Backup to an injured starter", players: [adder], drop: dropper }, bid: "Bid $4\u2013$7" }, trade: { idea: trade, ideasLoading: false, tradeWindow: { trade_deadline_week: 12, current_week: 8, trade_deadline_passed: false } } }));

  it("lists the waiver add (money-green bid chip) and the trade (value chip) as rows in ONE glass surface, and folds their tiles on phones", () => {
    render(<TodayOverview overview={busy()} {...props} />);
    const group = screen.getByTestId("today-also");
    expect(group.className).toContain("lg:hidden");
    const rows = within(group).getAllByTestId("today-also-row");
    expect(rows.map((r) => r.getAttribute("data-also-key"))).toEqual(["waivers", "trades"]);
    expect(rows[0]).toHaveTextContent("Add J. Add");
    const bid = within(rows[0]).getByTestId("today-also-chip");
    expect(bid).toHaveTextContent("Bid $4\u2013$7");
    expect(bid.outerHTML).toContain("var(--color-money)");
    expect(within(rows[1]).getByTestId("today-also-chip")).toHaveTextContent("450");
    // The tiles stay in the DOM (desktop cockpit) but carry the phone-fold class; Playoffs and Next week fold into the phone "More" group.
    expect(screen.getByTestId("overview-waivers").className).toContain("today-phone-folded");
    expect(screen.getByTestId("overview-trades").className).toContain("today-phone-folded");
    expect(screen.getByTestId("overview-playoffs").className).toContain("today-phone-folded");
    expect(screen.getByTestId("overview-nextWeek").className).toContain("today-phone-folded");
    const more = screen.getByTestId("today-more");
    expect(within(more).getAllByTestId("today-more-row").map((r) => r.getAttribute("data-also-key"))).toEqual(["playoffs", "nextWeek"]);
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

  it("the hero's own action is not drawn again: a waiver hero drops the waiver row, no hero lists every act row", () => {
    const { unmount } = render(<TodayOverview overview={busy()} {...props} heroKind="waiver" />);
    expect(within(screen.getByTestId("today-also")).getAllByTestId("today-also-row").map((r) => r.getAttribute("data-also-key"))).toEqual(["trades"]);
    unmount();
    render(<TodayOverview overview={buildTodayOverview(input())} {...props} />);
    expect(screen.queryByTestId("today-also")).toBeNull();
    expect(screen.getByTestId("overview-waivers").className).not.toContain("today-phone-folded");
  });

  it("the loading skeleton holds the Also today group's place and folds the same tiles", () => {
    render(<TodayOverview overview={buildTodayOverview(input())} {...props} pending />);
    expect(screen.getByTestId("skeleton-also-today").className).toContain("lg:hidden");
    expect(screen.getByTestId("skeleton-tile-waivers").className).toContain("today-phone-folded");
    expect(screen.getByTestId("skeleton-tile-playoffs").className).not.toContain("today-phone-folded");
  });

  it("the status chips and arrows are shared icons, not typed glyphs", () => {
    render(<TodayOverview overview={busy()} {...props} />);
    const text = document.body.textContent ?? "";
    for (const g of ["\u2713", "\u25BC", "\u2192", "\u21C4", "\u203A"]) expect(text).not.toContain(g);
  });
});

describe("Today actions", () => {
  it("an action with no destination has no href (never a dead \"#\")", () => {
    const a = { label: "Open", target: "link", link: null } as never;
    expect(actionHref(a, "L", "League", "/trade-hub/L")).toBeNull();
    expect(actionHref({ label: "Open", target: "link", link: "/x" } as never, "L", "League", "/trade-hub/L")).toBe("/x");
  });
});
