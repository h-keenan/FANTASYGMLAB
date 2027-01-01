import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ session: { access_token: "tok" } as unknown, loading: false }));
const nav = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api", () => ({ ApiError: class ApiError extends Error {}, api: { getDeskMoves: vi.fn(), postDeskMoveDone: vi.fn(), getDeskLive: vi.fn(), getLeaguesGlance: vi.fn() } }));
vi.mock("@/components/ui/PlayerOpenContext", async (orig) => ({ ...(await orig<object>()) }));

import { resetAccountCaches } from "@/lib/accountCaches";
import { api } from "@/lib/api";
import MovesPage from "./page";

const moves = () => ({
  ok: true,
  state: "moves",
  moves: [
    { id: "m1", league_id: "L1", league_name: "Dynasty Dudes", kind: "waiver", headline: "Pick up Tank Dell", reason: "He is the best free receiver.", route: "waivers", players: [{ player_id: "9", name: "Tank Dell", team: "HOU", position: "WR" }] },
    { id: "m2", league_id: "L2", league_name: "Work League", kind: "lineup", headline: "Start Josh Allen", reason: "Best matchup on your bench." },
    { id: "m3", league_id: "L1", league_name: "Dynasty Dudes", kind: "trade", headline: "Offer for a rusher", route: "trade_hub", done: true },
  ],
  open_count: 2,
  done_count: 1,
  done_available: true,
});

describe("Moves page", () => {
  beforeEach(() => {
    resetAccountCaches();
    auth.session = { access_token: "tok" };
    nav.replace.mockReset();
    vi.mocked(api.getDeskMoves).mockReset().mockResolvedValue(moves() as never);
    vi.mocked(api.postDeskMoveDone).mockReset().mockResolvedValue({ ok: true } as never);
  });

  it("lists the ranked moves, each opening the right page in the right league, with the done ones under Checked off", async () => {
    render(<MovesPage />);
    expect(await screen.findByRole("heading", { level: 1, name: "2 moves to make" })).toBeInTheDocument();
    expect(screen.getByTestId("move-open-m1")).toHaveAttribute("href", "/waivers/L1?name=Dynasty%20Dudes");
    expect(screen.getByTestId("move-open-m2")).toHaveAttribute("href", "/matchup/L2?name=Work%20League");
    expect(screen.getByTestId("move-open-m3")).toHaveAttribute("href", "/trade-hub/L1?name=Dynasty%20Dudes");
    expect(screen.getByTestId("move-open-m1")).toHaveTextContent("Waivers in Dynasty Dudes");
    expect(screen.getByTestId("move-open-m1")).toHaveTextContent("He is the best free receiver.");
    expect(screen.getByTestId("moves-done")).toHaveTextContent("Offer for a rusher");
    expect(screen.getAllByTestId("player-avatar-slot")).toHaveLength(1);
    expect(screen.getByText("Checking a move off only marks it here. It never changes your league.")).toBeInTheDocument();
  });

  it("checks a move off at once, saves it, and moves it under Checked off", async () => {
    render(<MovesPage />);
    const check = await screen.findByTestId("move-check-m2");
    expect(check).toHaveAttribute("aria-checked", "false");
    await act(async () => {
      fireEvent.click(check);
    });
    expect(api.postDeskMoveDone).toHaveBeenCalledWith("m2", true);
    expect(await screen.findByRole("heading", { level: 1, name: "1 move to make" })).toBeInTheDocument();
    expect(screen.getByTestId("moves-done")).toHaveTextContent("Start Josh Allen");
  });

  it("puts the move back and says so when the save is refused", async () => {
    vi.mocked(api.postDeskMoveDone).mockRejectedValue(new Error("nope"));
    render(<MovesPage />);
    await act(async () => {
      fireEvent.click(await screen.findByTestId("move-check-m2"));
    });
    expect(await screen.findByText("That did not save. Try again.")).toBeInTheDocument();
    expect(screen.getByTestId("move-check-m2")).toHaveAttribute("aria-checked", "false");
  });

  it("pauses the check-off when the server could not read which were done", async () => {
    vi.mocked(api.getDeskMoves).mockResolvedValue({ ...moves(), done_available: false } as never);
    render(<MovesPage />);
    expect(await screen.findByText(/could not be loaded, so some may show as open/)).toBeInTheDocument();
    expect(screen.queryByTestId("move-check-m1")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Moves" })).toBeInTheDocument();
  });

  it("follows the server's plan limits: the Pro note and the leagues it could not read", async () => {
    vi.mocked(api.getDeskMoves).mockResolvedValue({ ...moves(), locked_kinds: ["waiver", "trade"], missing_leagues: [{ league_id: "L9", league_name: "Old League" }] } as never);
    render(<MovesPage />);
    expect(await screen.findByText("Waiver and trade moves are part of Pro.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See Pro" })).toHaveAttribute("href", "/premium");
    expect(screen.getByText("Old League could not be read, so its moves are not here yet.")).toBeInTheDocument();
  });

  it("shows the server's own line when nothing needs you", async () => {
    vi.mocked(api.getDeskMoves).mockResolvedValue({ ok: true, state: "all_clear", moves: [], message: "You are all set this week." } as never);
    render(<MovesPage />);
    expect(await screen.findByText("You are all set this week.")).toBeInTheDocument();
    expect(screen.queryByTestId("move-row")).toBeNull();
  });

  it("treats an older server (404) as no moves, not an error", async () => {
    vi.mocked(api.getDeskMoves).mockRejectedValue(Object.assign(new Error("nope"), { status: 404 }));
    render(<MovesPage />);
    expect(await screen.findByText("No moves to show right now.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers Try again when the moves fail to load", async () => {
    vi.mocked(api.getDeskMoves).mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue(moves() as never);
    render(<MovesPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("move-open-m1")).toBeInTheDocument();
  });

  it("sends a signed-out visitor to sign in", async () => {
    auth.session = null;
    render(<MovesPage />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    expect(api.getDeskMoves).not.toHaveBeenCalled();
  });
});
