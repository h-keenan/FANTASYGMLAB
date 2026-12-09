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
    opponent_defense_tier: "weak", overall_rating: null, acquisition: "free_agent_now", category, also: [], why: `Why ${id}.`, board_score: 1, value: 3000, value_delta: 500, lineup: {},
    add_drop: { add: { player_id: id, name: `Name ${id}`, position: "WR" }, drop: { player_id: "cut", name: "Cut Guy", position: "WR" }, open_spot: false, no_good_drop: false, why: "" },
    evidence: { ppg: 10.2, proj_ppg: null, position_rank: 20, opponent: "CAR", opponent_defense_tier: "weak", usage: null, roster_pct: null, cost: { text: "Free agent: add now, no bid" } },
    signals: [
      { key: "role", label: "Role", agree: null, text: "Snaps 66% last 4" },
      { key: "volume", label: "Volume", agree: null, text: "Snaps 66% last 4" },
      { key: "output", label: "Output", agree: true, text: "10.2 PPG" },
      { key: "schedule", label: "Schedule", agree: true, text: "Weak matchup vs CAR" },
      { key: "lineup", label: "Lineup math", agree: true, text: "Beats your FLEX" },
      { key: "cost", label: "Cost", agree: true, text: "Free agent: add now, no bid" },
    ],
    signals_agree: 4, signals_known: 6, signals_total: 6, ...extra,
  } as WaiverBoardItem;
}

function board(): WaiverBoard {
  const empty = (label: string, reason: string) => ({ label, count: 0, items: [], empty_reason: reason });
  const stashes = [item("a", "stashes"), item("b", "stashes", { also: ["Next-year stashes"] }), item("c", "stashes"), item("d", "stashes")];
  return {
    model_version: "x", checked: 120, actionable: 100, total: 4, needs: 0, no_need: true,
    counts: { upgrades: 0, stashes: 3, block: 0, streamers: 1, next_year: 0, swap: 0 },
    categories: {
      upgrades: empty("Upgrades", "None. Best priced add per position (pts/wk): QB +0.1. The bar is 0.25."),
      stashes: { label: "Stashes", count: 4, items: stashes, empty_reason: "" },
      block: empty("Block", "Playoff odds are not ready, so likely opponents are unknown."),
      streamers: { label: "Streamers this week", count: 1, items: [item("s", "streamers", { week_only: true })], empty_reason: "" },
      next_year: empty("Next-year stashes", "Dynasty and keeper leagues only."), swap: empty("Swap dead weight", "None. No bench player is cuttable."),
    },
    best_move: stashes[0],
    not_shown: [{ category: "upgrades", label: "Upgrades", reason: "None. Best priced add per position (pts/wk): QB +0.1. The bar is 0.25." }],
    fits: { a: "Stashes", s: "Streamers this week" }, cut: { player_id: "cut", name: "Cut Guy", value: 2000 },
  };
}

describe("WaiverBoardSection", () => {
  it("shows the hero, best move with evidence and 'N of 6 signals agree', top 2 per card and the not-shown reasons", () => {
    render(<WaiverBoardSection board={board()} addNowHref={null} />);
    expect(screen.getByText("Strong roster. 4 moves still help you.")).toBeTruthy();
    expect(screen.getByText("Checked 120 free agents")).toBeTruthy();
    const best = screen.getByTestId("best-move");
    expect(within(best).getByText("4 of 6 signals agree")).toBeTruthy();
    expect(within(best).getByTestId("evidence-schedule")).toBeTruthy();
    expect(within(best).getByTestId("evidence-role").textContent).toContain("Snaps 66% last 4");
    const card = screen.getByTestId("board-card-stashes");
    expect(within(card).getAllByTestId("board-item").length).toBe(2);
    fireEvent.click(within(card).getByRole("button", { name: /See 1 more/ }));
    expect(within(card).getAllByTestId("board-item").length).toBe(3);
    expect(within(card).getAllByText("Also: Next-year stashes").length).toBe(1);
    // The Best move player (a) is shown once, in the Best move card, not repeated in his category list.
    expect(within(card).queryByText(/Name a/)).toBeNull();
    const notShown = screen.getByTestId("board-not-shown");
    expect(within(notShown).getByText(/The bar is 0.25/)).toBeTruthy();
    expect(screen.queryByTestId("board-card-upgrades")).toBeNull();
    expect(screen.queryByText(/Pro adds usage/)).toBeNull();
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
});
