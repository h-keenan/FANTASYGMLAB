import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SeasonWrapped } from "@/components/SeasonWrapped";
import type { WrappedCard, WrappedDeck } from "@/lib/wrapped";

vi.mock("@/components/PlayerAvatar", () => ({ PlayerAvatar: ({ name, playerId }: { name?: string; playerId?: string | null }) => <span data-testid="avatar" data-id={playerId ?? ""}>{name}</span> }));
vi.mock("@/lib/useShareImage", () => ({ useShareImage: () => ({ onClick: vi.fn(), busy: false, label: (l: string) => l, status: null }) }));
vi.mock("@/lib/useOverlay", () => ({ useOverlay: ({ onClose }: { onClose: () => void }) => ({ hidden: false, zIndex: 80, back: onClose, closeAll: onClose, canGoBack: false }) }));
vi.mock("@/lib/useSheetDragDismiss", () => ({ useSheetDragDismiss: () => ({ sheetRef: { current: null } }) }));

const P = { id: "4034", headshot_id: "4034", name: "Bijan Robinson", pos: "RB", team: "ATL" };
const card = (id: string, data: Record<string, unknown> | null): WrappedCard => ({ id, eyebrow: "EYE", title: `Title ${id}`, sub: null, pro: false, locked: false, data });
const deck: WrappedDeck = {
  kind: "real",
  partial: false,
  season_label: "2026 season",
  team_name: "Gridiron Ghosts",
  cards: [
    card("intro", { record: "10-4", outcome: "Rank 2 of 12", rank: 2, teams: 12, points_for: 1684, weeks: 14 }),
    card("mvp", { player: P, pts: 287.4, over_proj: null, ppg: 20.5, best: { week: null, pts: 41.2 }, share: 17 }),
    card("luck", { actual_wins: 10, expected_wins: 11.4, diff: -1.4, games: 14 }),
  ],
};

describe("SeasonWrapped deck", () => {
  it("is a swipeable story with a real headshot for the MVP and the same wins-vs-expected on the intro and the gauge", () => {
    const onClose = vi.fn();
    render(<SeasonWrapped deck={deck} itemId="L1" onClose={onClose} />);
    expect(screen.getByTestId("season-wrapped")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuemax")).toBe("4");
    expect(screen.getByTestId("wrapped-intro")).toBeTruthy();
    expect(screen.getByText("-1.4").className).toContain("wrapped-tone-neutral");
    expect(screen.getByRole("button", { name: "Share my season" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share this card" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByTestId("wrapped-mvp")).toBeTruthy();
    expect(screen.getByTestId("avatar").getAttribute("data-id")).toBe("4034");
    expect(screen.getByText("B. Robinson")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByTestId("wrapped-luck")).toBeTruthy();
    expect(screen.getByLabelText("-1.4 wins vs expected")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByTestId("wrapped-share")).toBeTruthy();
    expect(screen.getByLabelText("10-4")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share this card" })).toBeNull();
    expect(screen.getByRole("button", { name: "Share my season" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close Season wrapped" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("renders the lineup calls, playoff path and best move slides with real avatars and cyan share buttons", () => {
    const Q = { id: "5001", headshot_id: "5001", name: "Dan Okafor", pos: "WR", team: "SEA" };
    const extras: WrappedDeck = {
      ...deck,
      kind: "sim",
      cards: [
        deck.cards[0],
        card("bench", { left_total: 86.4, per_week: 6.2, weeks: 14, started_pct: 94, cost_wins: 2, cost_weeks: [3, 9], miss: { player: Q, week: 9, pts: 24.6 } }),
        card("playoffs", { seed: 3, bye: false, outcome: "Won the title", rounds: [{ week: 16, round: "Semifinal", result: "win", pts: 132.4, opp_pts: 118.9, opponent: "Gridiron Ghosts", mvp: { player: P, pts: 31.2 }, left_on_bench: null }] }),
        card("bestmove", { type: "pickup", week: 3, net: 41, player: Q, dropped: P, runner_up: null }),
      ],
    };
    render(<SeasonWrapped deck={extras} itemId="L1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByTestId("wrapped-bench")).toBeTruthy();
    expect(screen.getByLabelText("86.4")).toBeTruthy();
    expect(screen.getByRole("img", { name: "94% of your best lineup" })).toBeTruthy();
    expect(screen.getByTestId("avatar").getAttribute("data-id")).toBe("5001");
    expect(screen.getByText("D. Okafor")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByTestId("wrapped-playoffs")).toBeTruthy();
    expect(screen.getByText("Won the title")).toBeTruthy();
    expect(screen.getByText("vs Gridiron Ghosts")).toBeTruthy();
    expect(screen.getByText(/B\. Robinson/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByTestId("wrapped-bestmove")).toBeTruthy();
    expect(screen.getByText("Pickup · Wk 3")).toBeTruthy();
    expect(screen.getByText("Dropped B. Robinson")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share this card" })).toBeTruthy();
  });
  it("the best trade slide says how many players it had no room for", () => {
    const pl = (n: number) => ({ id: String(7000 + n), headshot_id: String(7000 + n), name: `Player Number${n}`, pos: "WR", team: "SEA" });
    const trades: WrappedDeck = {
      ...deck,
      kind: "sim",
      cards: [deck.cards[0], card("trades", { best: { grade: "A", week: 5, net: 31.2, got: [pl(1), pl(2), pl(3), pl(4)], sent: [pl(5), pl(6)] } })],
    };
    render(<SeasonWrapped deck={trades} itemId="L1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByTestId("wrapped-moves")).toBeTruthy();
    expect(screen.getByTestId("wrapped-trade-more-got").textContent).toBe("+2 more");
    expect(screen.queryByTestId("wrapped-trade-more-sent")).toBeNull();
  });
});
