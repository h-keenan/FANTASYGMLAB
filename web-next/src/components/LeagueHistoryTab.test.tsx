import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { HistoryTab } from "./LeagueHistoryTab";
import { api, type HistoryResponse } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getLeagueHistory: vi.fn() } };
});

const CURRENT: HistoryResponse = {
  ok: true,
  reason: "",
  selected_league_id: "L2",
  seasons: [
    { league_id: "L2", season: "2026", name: "Current" },
    { league_id: "L1", season: "2025", name: "Older" },
  ],
  transactions: [],
};

describe("HistoryTab", () => {
  it("keeps the season picker when an older season fails to load, and recovers on another pick", async () => {
    vi.mocked(api.getLeagueHistory).mockRejectedValue(new Error("boom"));
    render(<HistoryTab leagueId="L2" initialFilter="All" cache={{ L2: CURRENT }} setCache={() => {}} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("tab", { name: "2025" }));
    });

    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "2026" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "2025" })).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole("tab", { name: "2026" }));
    });
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("treats an answer without its lists as a failed load", async () => {
    vi.mocked(api.getLeagueHistory).mockResolvedValue({} as HistoryResponse);
    const setCache = vi.fn();
    render(<HistoryTab leagueId="L2" initialFilter="All" cache={{}} setCache={setCache} />);

    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(setCache).not.toHaveBeenCalled();
  });
});
