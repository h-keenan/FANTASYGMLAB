import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WaiverBoardSection, WaiverExploreTable } from "./WaiverBoard";
import type { WaiverBoard, WaiverBoardItem } from "@/lib/waiverBoard";
import type { WaiverPlayer } from "@/lib/api";

function item(id: string, category: WaiverBoardItem["category"], extra: Partial<WaiverBoardItem> = {}): WaiverBoardItem {
  return {
    player_id: id, name: `Name ${id}`, position: "WR", team: "HOU", age: 24, status: null, injury_status: null, tier: null, opportunity_label: null,
    score: 3000, position_rank: 20, overall_rank: 50, stale_free_agent: false, injury_replacement_fit: false, injury_replacement_note: "",
    sleeper_trending_add: false, sleeper_trending_add_count: null, sleeper_trending_add_rank: null, opponent: "CAR", opponent_is_home: null,
    opponent_defense_tier: "weak", overall_rating: null, acquisition: "free_agent_now", category, kind: "now", priority: 0.5, also: [], why: `Why ${id}.`, board_score: 1, value: 3000, value_delta: 500, lineup: {},
    add_drop: { add: { player_id: id, name: `Name ${id}`, position: "WR" }, drop: { player_id: "cut", name: "Cut Guy", position: "WR" }, drop_cost: { player_id: "cut", name: "Cut Guy", position: "WR", position_rank: 40, ppg: 7.1, value: 1200, start_share: 0, value_delta: 900, ppg_delta: 1.5, text: "You lose Cut Guy (WR40, 7.1 ppg, value 1,200). Add vs him: +900 value, +1.5 ppg." }, open_spot: false, no_good_drop: false, hold: false, why: "" },
    evidence: { ppg: 10.2, proj_ppg: null, position_rank: 20, opponent: "CAR", opponent_defense_tier: "weak", usage: null, roster_pct: null, cost: { text: "Free agent: add now, no bid" } },
    signals: [
      { key: "role", label: "Role", agree: null, text: "Snaps 66% last 4" },
      { key: "volume", label: "Volume", agree: true, text: "11.0 opps/g" },
      { key: "output", label: "Output", agree: true, text: "10.2 PPG" },
      { key: "outlook", label: "Schedule", agree: true, text: "Weak matchup vs CAR" },
    ],
    signals_agree: 3, signals_known: 4, signals_total: 4, ...extra,
  } as WaiverBoardItem;
}

function board(): WaiverBoard {
  const empty = (label: string, reason: string) => ({ label, count: 0, items: [], empty_reason: reason });
  const stashes = [item("a", "stashes"), item("b", "stashes", { also: ["Next-year stashes"] }), item("c", "stashes"), item("d", "stashes")];
  return {
    model_version: "x", checked: 120, actionable: 100, total: 4, needs: 0, no_need: true,
    counts: { upgrades: 0, stashes: 3, block: 0, streamers: 1, next_year: 0, dynasty_upside: 0, swap: 0 },
    categories: {
      upgrades: empty("Upgrades", "None. Best priced add per position (pts/wk): QB +0.1. The bar is 0.25."),
      stashes: { label: "Stashes", count: 4, items: stashes, empty_reason: "" },
      block: empty("Block", "Playoff odds are not ready, so likely opponents are unknown."),
      streamers: { label: "Streamers this week", count: 1, items: [item("s", "streamers", { week_only: true })], empty_reason: "" },
      next_year: empty("Next-year stashes", "Dynasty and keeper leagues only."), dynasty_upside: empty("Dynasty upside", "Dynasty and keeper leagues only."), swap: empty("Swap dead weight", "None. No bench player is cuttable."),
    },
    best_move: { ...stashes[0], best_move_reason: "You're in a playoff race: this week's points come first." },
    not_shown: [{ category: "upgrades", label: "Upgrades", reason: "None. Best priced add per position (pts/wk): QB +0.1. The bar is 0.25." }],
    fits: { a: "Stashes", s: "Streamers this week" }, cut: { player_id: "cut", name: "Cut Guy", value: 2000 },
  };
}

describe("WaiverBoardSection data chips", () => {
  it("shows trending adds, the matchup and an injury gap chip that opens its note", () => {
    const b = board();
    b.categories.stashes.items[1] = item("b", "stashes", { sleeper_trending_add_count: 1240, opponent_is_home: false, injury_replacement_note: "Covers an injured RB1." });
    render(<WaiverBoardSection board={b} addNowHref={null} />);
    // The matchup chip rides the card face; trending adds and the injury gap open with the card (the Best move player a is the hero, not in the list).
    expect(screen.getAllByTestId("board-chip-matchup").map((c) => c.textContent)).toContain("@ CAR \u00B7 soft D");
    fireEvent.click(within(screen.getByTestId("board-card-stashes")).getAllByTestId("board-item-toggle")[0]);
    expect(screen.getByTestId("board-chip-trending").textContent).toBe("\u2191 1,240 adds");
    expect(screen.queryByTestId("board-injury-note")).toBeNull();
    fireEvent.click(screen.getByTestId("board-injury-chip"));
    expect(screen.getByTestId("board-injury-note").textContent).toBe("Covers an injured RB1.");
  });
});

describe("WaiverBoardSection add and drop names", () => {
  it("makes the add and drop players tappable buttons", () => {
    render(<WaiverBoardSection board={board()} addNowHref={null} />);
    fireEvent.click(within(screen.getByTestId("board-card-stashes")).getAllByTestId("board-item-toggle")[0]);
    const line = screen.getAllByTestId("board-add-drop")[0];
    expect(within(line).getByRole("button", { name: /^Open N/i })).toBeTruthy();
    expect(within(line).getByRole("button", { name: "Open Cut Guy" })).toBeTruthy();
  });
});

describe("WaiverBoardSection", () => {
  it("shows ONE hero pickup with one Review add button; the why (evidence, signals, drop cost) opens in place", () => {
    render(<WaiverBoardSection board={board()} addNowHref={null} />);
    expect(screen.getByText("Add N. a")).toBeTruthy();
    expect(screen.getByText("Best add this week")).toBeTruthy();
    expect(screen.getByText("+500")).toBeTruthy();
    expect(screen.getByTestId("board-hero-chips").textContent).toContain("Checked 120 free agents");
    expect(screen.getAllByRole("button", { name: "Review add" }).length).toBe(1);
    expect(screen.queryByTestId("best-move")).toBeNull();
    fireEvent.click(screen.getByTestId("best-add-why-toggle"));
    const best = screen.getByTestId("best-move");
    expect(within(best).getByText("3 of 4 signals agree")).toBeTruthy();
    expect(within(best).getByTestId("best-move-reason").textContent).toBe("You're in a playoff race: this week's points come first.");
    expect(within(best).getByTestId("board-drop-cost").textContent).toContain("You lose Cut Guy (WR40, 7.1 ppg, value 1,200)");
    expect(within(best).getByTestId("evidence-outlook")).toBeTruthy();
    expect(within(best).getByTestId("evidence-role").textContent).toContain("Snaps 66% last 4");
    const card = screen.getByTestId("board-card-stashes");
    // Three picks in the list (the hero is not repeated): all show, so there is no "See all" row.
    expect(within(card).getAllByTestId("board-item").length).toBe(3);
    expect(screen.queryByTestId("board-card-stashes-expand")).toBeNull();
    fireEvent.click(within(card).getAllByTestId("board-item-toggle")[0]);
    expect(within(card).getAllByText("Also: Next-year stashes").length).toBe(1);
    // The Best move player (a) is shown once, in the Best move card, not repeated in his category list.
    expect(within(card).queryByText(/Name a/)).toBeNull();
    const notShown = screen.getByTestId("board-not-shown");
    expect(within(notShown).getByText(/The bar is 0.25/)).toBeTruthy();
    expect(screen.queryByTestId("board-card-upgrades")).toBeNull();
    expect(screen.queryByText(/Pro adds usage/)).toBeNull();
  });
});

describe("WaiverBoardSection top 3 per list", () => {
  it("shows three picks, a 'See all N' row with the hidden count, and expands in place", () => {
    const b = board();
    const many = ["a", "b", "c", "d", "e", "f"].map((id) => item(id, "stashes"));
    b.categories.stashes = { label: "Stashes", count: 6, items: many, empty_reason: "" };
    b.best_move = null;
    render(<WaiverBoardSection board={b} addNowHref={null} />);
    const card = screen.getByTestId("board-card-stashes");
    expect(within(card).getAllByTestId("board-item").length).toBe(3);
    expect(within(card).getByText("top 3 of 6")).toBeTruthy();
    const expand = screen.getByTestId("board-card-stashes-expand");
    expect(expand.textContent).toContain("See all 6 stashes");
    expect(expand.textContent).toContain("3 more");
    fireEvent.click(expand);
    expect(within(card).getAllByTestId("board-item").length).toBe(6);
    expect(screen.getByTestId("board-card-stashes-expand").textContent).toContain("Show fewer");
  });
});

describe("WaiverExploreTable", () => {
  it("sorts by value gained and shows the fit category", () => {
    const players = [item("a", "stashes", { score: 3000 }), item("z", "stashes", { score: 5000 })] as unknown as WaiverPlayer[];
    render(<WaiverExploreTable players={players} board={board()} />);
    const rows = screen.getAllByTestId("explore-row");
    expect(rows[0].textContent).toContain("Name z");
    expect(rows[0].textContent).toContain("+3,000");
    expect(rows[1].textContent).toContain("Stashes");
  });

  it("reserves a minimum Fits column width so a wrapped two-word tag stays at two clean lines", () => {
    const players = [item("a", "stashes", { score: 3000 })] as unknown as WaiverPlayer[];
    const b = board();
    b.fits = { a: "Next-year stashes" };
    render(<WaiverExploreTable players={players} board={b} />);
    const cell = screen.getByTestId("explore-fits");
    expect(cell.className).toContain("min-w-[7rem]");
    expect(cell.textContent).toBe("Next-year stashes");
  });
});
