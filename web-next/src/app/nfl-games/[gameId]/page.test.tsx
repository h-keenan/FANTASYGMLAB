import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ session: { access_token: "tok" } as unknown, loading: false }));
const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), gameId: "2026_17_NE_BUF" }));
vi.mock("next/navigation", () => ({ useRouter: () => nav, useParams: () => ({ gameId: nav.gameId }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api", () => ({ ApiError: class ApiError extends Error {}, api: { getDeskLive: vi.fn(), getGameKeyPlayers: vi.fn() } }));
vi.mock("@/components/ui/PlayerOpenContext", async (orig) => ({ ...(await orig<object>()) }));

import { api } from "@/lib/api";
import NflGamePage from "./page";

const live = {
  ok: true,
  state: "live",
  games: [
    { game_id: "2026_17_NE_BUF", away: "NE", home: "BUF", state: "live", label: "Q4 2:11", away_score: 17, home_score: 24, scores_available: true, your_starters: [{ player_id: "1", name: "Josh Allen", position: "QB", team: "BUF", leagues: [{ league_id: "L1", league_name: "Dynasty Dudes" }] }] },
  ],
};
const keys = {
  ok: true,
  game_id: "2026_17_NE_BUF",
  state: "live",
  mode: "performers",
  players: [
    { player_id: "1", name: "Josh Allen", position: "QB", team: "BUF", points: 21.4, stat_line: "18/25, 210 yds, 2 TD" },
    { player_id: "2", name: "Drake Maye", position: "QB", team: "NE", points: 15, stat_line: "12/20, 150 yds" },
  ],
};

describe("NFL game page", () => {
  beforeEach(() => {
    auth.session = { access_token: "tok" };
    nav.gameId = "2026_17_NE_BUF";
    nav.replace.mockReset();
    nav.push.mockReset();
    vi.mocked(api.getDeskLive).mockReset().mockResolvedValue(live as never);
    vi.mocked(api.getGameKeyPlayers).mockReset().mockResolvedValue(keys as never);
  });

  it("shows the score card, your players and the key players, every player with a photo slot", async () => {
    render(<NflGamePage />);
    expect(await screen.findByTestId("game-score-card")).toHaveTextContent("17 - 24");
    expect(screen.getByTestId("game-score-card")).toHaveTextContent("Q4 2:11");
    expect(await screen.findByTestId("game-key-player-2")).toHaveTextContent("12/20, 150 yds");
    // A player of yours who is also a key player shows once: in Key players, marked Yours, with his league.
    expect(screen.queryByTestId("game-your-player-1")).not.toBeInTheDocument();
    expect(screen.getByTestId("game-key-player-1")).toHaveTextContent("Yours");
    expect(screen.getByTestId("game-key-player-1")).toHaveTextContent("Dynasty Dudes");
    expect(screen.getByTestId("game-key-player-1")).toHaveTextContent("21.4");
    expect(screen.getAllByTestId("player-avatar-slot").length).toBe(2);
    expect(api.getGameKeyPlayers).toHaveBeenCalledWith("2026_17_NE_BUF", expect.anything());
  });

  it("opens from a two-team link (Today's strip) by finding the game in the feed", async () => {
    nav.gameId = "NE-BUF";
    render(<NflGamePage />);
    expect(await screen.findByTestId("game-score-card")).toHaveTextContent("17 - 24");
    await waitFor(() => expect(api.getGameKeyPlayers).toHaveBeenCalledWith("2026_17_NE_BUF", expect.anything()));
  });

  it("offers Try again when the key players fail, and shows them after", async () => {
    vi.mocked(api.getGameKeyPlayers).mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(keys as never);
    render(<NflGamePage />);
    expect(await screen.findByText("The key players for this game didn't load")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("game-key-player-2")).toBeInTheDocument();
  });

  it("hides the key players quietly on an older server (404)", async () => {
    vi.mocked(api.getGameKeyPlayers).mockRejectedValue(Object.assign(new Error("nope"), { status: 404 }));
    render(<NflGamePage />);
    await screen.findByTestId("game-score-card");
    await waitFor(() => expect(api.getGameKeyPlayers).toHaveBeenCalled());
    expect(screen.queryByTestId("game-key-players")).toBeNull();
    expect(screen.queryByTestId("game-key-players-failed")).toBeNull();
  });

  it("says so when the game is not on this week's schedule, and for a bad link", async () => {
    nav.gameId = "KC-DEN";
    const { unmount } = render(<NflGamePage />);
    expect(await screen.findByText("This game is not on this week's schedule")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See this week's games" }));
    expect(nav.push).toHaveBeenCalledWith("/nfl-games");
    unmount();
    nav.gameId = "nonsense";
    render(<NflGamePage />);
    expect(await screen.findByText("We can't find that game")).toBeInTheDocument();
  });

  it("offers Try again when the games feed fails", async () => {
    vi.mocked(api.getDeskLive).mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(live as never);
    render(<NflGamePage />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("game-score-card")).toBeInTheDocument();
  });

  it("sends a signed-out visitor to sign in", async () => {
    auth.session = null;
    render(<NflGamePage />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(api.getDeskLive).not.toHaveBeenCalled();
  });
});
