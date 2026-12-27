import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SeasonStatsLauncher } from "@/components/SeasonStats";

vi.mock("@/components/PlayerAvatar", () => ({ PlayerAvatar: ({ name }: { name?: string }) => <span data-testid="avatar">{name}</span> }));

const P = { id: "1", headshot_id: "1", name: "Marcus Reedy", pos: "WR", team: "MIA" };
const card = (id: string, data: Record<string, unknown>) => ({ id, eyebrow: "E", title: "T", sub: null, pro: false, locked: false, data });
const deck = {
  kind: "real", partial: false, season_label: "2026 season", team_name: "Dynasty Dogs",
  cards: [
    card("bench", {
      left_total: 58.4, per_week: 4.2, weeks: 14, started_pct: 96, cost_wins: 2, cost_weeks: [3, 6], miss: null, your_points: 1624.8, best_possible: 1683.2,
      top_misses: [{ player: P, week: 6, slot: "WR", pts: 19.4 }], week_rows: [{ week: 6, pts: 100, best: 119.4, left: 19.4 }],
    }),
    card("luck", { actual_wins: 9, expected_wins: 7, diff: 2, games: 14 }),
  ],
};

describe("SeasonStatsLauncher", () => {
  it("loads on press, shows the bench card with J. Surname and an avatar, and expands every week", async () => {
    const load = vi.fn().mockResolvedValue(deck);
    render(<SeasonStatsLauncher load={load} />);
    expect(load).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Season stats" }));
    expect(screen.getByRole("status", { name: /season stats/i })).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("season-stats-cards")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /Coulda-woulda lineup/ }));
    expect(screen.getByText("1624.8")).toBeTruthy();
    expect(screen.getByText("1683.2")).toBeTruthy();
    expect(screen.getByText("M. Reedy")).toBeTruthy();
    expect(screen.getByText("+19.4")).toBeTruthy();
    expect(screen.getByTestId("avatar")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "See every week" }));
    expect(screen.getByTestId("season-stats-weeks")).toBeTruthy();
    expect(screen.getByText("Scored 100.0, best 119.4")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Luck index/ })).toBeTruthy();
  });

  it("says so when there is nothing to show, and offers a retry on error", async () => {
    const { unmount } = render(<SeasonStatsLauncher load={() => Promise.resolve({ cards: [] })} />);
    fireEvent.click(screen.getByRole("button", { name: "Season stats" }));
    await waitFor(() => expect(screen.getByTestId("season-stats-empty")).toBeTruthy());
    unmount();
    render(<SeasonStatsLauncher load={() => Promise.reject(new Error("x"))} />);
    fireEvent.click(screen.getByRole("button", { name: "Season stats" }));
    await waitFor(() => expect(screen.getByTestId("season-stats-error")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });
});
