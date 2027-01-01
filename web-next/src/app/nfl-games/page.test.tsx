import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ session: { access_token: "tok" } as unknown, loading: false }));
const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api", () => ({ ApiError: class ApiError extends Error {}, api: { getDeskLive: vi.fn() } }));
vi.mock("@/components/ui/PlayerOpenContext", async (orig) => ({ ...(await orig<object>()) }));

import { api } from "@/lib/api";
import NflGamesPage from "./page";

const live = {
  ok: true,
  state: "live",
  week: 17,
  games: [
    { game_id: "2026_17_NE_BUF", away: "NE", home: "BUF", state: "live", label: "Q4 2:11", away_score: 17, home_score: 24, scores_available: true, has_your_starters: true, your_starters: [{ player_id: "1", name: "Josh Allen" }] },
    { game_id: "2026_17_KC_DEN", away: "KC", home: "DEN", state: "final", away_score: 20, home_score: 10, scores_available: true },
    { game_id: "2026_17_SF_SEA", away: "SF", home: "SEA", state: "before", kickoff_at: "2099-01-04T21:00:00Z" },
  ],
};

describe("NFL games page", () => {
  beforeEach(() => {
    auth.session = { access_token: "tok" };
    auth.loading = false;
    nav.replace.mockReset();
    vi.mocked(api.getDeskLive).mockReset().mockResolvedValue(live as never);
  });

  it("lists the week's games in groups, each a link to its game page, with our helmets and no logos", async () => {
    render(<NflGamesPage />);
    const rows = await screen.findAllByTestId("nfl-game-row");
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(["/nfl-games/2026_17_NE_BUF", "/nfl-games/2026_17_SF_SEA", "/nfl-games/2026_17_KC_DEN"]);
    expect(screen.getByRole("heading", { name: "Live now" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Coming up" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Final" })).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent(/Patriots(NE)?17/);
    expect(rows[0]).toHaveTextContent("1 of yours");
    expect(screen.getAllByTestId("team-helmet").length).toBe(6);
    expect(document.querySelector("img")).toBeNull();
  });

  it("says plainly when there are no games, with the server's own words", async () => {
    vi.mocked(api.getDeskLive).mockResolvedValue({ ok: true, state: "offseason", games: [], message: "The season is over." } as never);
    render(<NflGamesPage />);
    expect(await screen.findByText("No games to show right now")).toBeInTheDocument();
    expect(screen.getByText("The season is over.")).toBeInTheDocument();
  });

  it("treats an older server (404) as no games, not an error", async () => {
    vi.mocked(api.getDeskLive).mockRejectedValue(Object.assign(new Error("nope"), { status: 404 }));
    render(<NflGamesPage />);
    expect(await screen.findByText("No games to show right now")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers Try again when the read fails and shows the games after it works", async () => {
    vi.mocked(api.getDeskLive).mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(live as never);
    render(<NflGamesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findAllByTestId("nfl-game-row")).toHaveLength(3);
  });

  it("keeps the games on screen when a refresh fails, with a Try again strip", async () => {
    render(<NflGamesPage />);
    await screen.findAllByTestId("nfl-game-row");
    vi.mocked(api.getDeskLive).mockRejectedValueOnce(new Error("Failed to fetch"));
    fireEvent.click(screen.getByRole("button", { name: "Refresh games" }));
    await screen.findByTestId("refresh-failed-strip");
    expect(screen.getAllByTestId("nfl-game-row")).toHaveLength(3);
  });

  it("sends a signed-out visitor to sign in and reads nothing", async () => {
    auth.session = null;
    render(<NflGamesPage />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(api.getDeskLive).not.toHaveBeenCalled();
  });
});
