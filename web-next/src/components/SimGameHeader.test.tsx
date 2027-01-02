import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { SimGame } from "@/lib/simGame";

import { SimGameHeader, SimStatusChips } from "./SimGameHeader";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/gm-game", useSearchParams: () => new URLSearchParams("game=g1") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: null, loading: false, signOut: vi.fn() }) }));
vi.mock("@/context/ValuationLensContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/context/ValuationLensContext")>();
  return { ...actual, useValuationLens: () => ({ lens: "Dynasty", setLens: vi.fn() }) };
});

const game = {
  id: "g1",
  phase: "regular",
  week: 3,
  settings: { regular_weeks: 14 },
  dynasty: { season_no: 1, seasons: 5, year: 2026 },
  you: { team_id: "t1", name: "Trade Deadline Titans", wins: 0, losses: 2, ties: 0, rank: 12, pf: 132.3 },
  pending: { lineup_warnings: 1, inbox: 1 },
} as unknown as SimGame;

describe("SimGameHeader", () => {
  it("shows the Fantasy Sim controller tile and opens the one header menu", async () => {
    render(<SimGameHeader game={game} onHub={() => {}} onTeam={() => {}} onMore={() => {}} onSearch={() => {}} />);
    const tile = screen.getByTestId("place-button-compact");
    expect(tile).toHaveAttribute("aria-label", "Fantasy Sim, Solo game. Switch league or game");
    expect(screen.getByTestId("product-tile-sim")).toBeInTheDocument();
    fireEvent.click(tile);
    expect(await screen.findByRole("dialog", { name: "Menu" })).toBeInTheDocument();
  });

  it("is one line: back, week + season, team chip, search, menu", () => {
    const onHub = vi.fn();
    const onTeam = vi.fn();
    const onMore = vi.fn();
    render(<SimGameHeader game={game} onHub={onHub} onTeam={onTeam} onMore={onMore} onSearch={() => {}} />);
    expect(screen.getByTestId("game-heading-phone")).toHaveTextContent("Wk 3/14");
    expect(screen.getByTestId("dynasty-progress-phone")).toHaveTextContent("S1 2026");
    fireEvent.click(screen.getByRole("button", { name: "Back to all games" }));
    expect(onHub).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("sim-team-chip"));
    expect(onTeam).toHaveBeenCalledWith("t1");
    fireEvent.click(screen.getByRole("button", { name: /Game menu/ }));
    expect(onMore).toHaveBeenCalled();
  });

  it("search finds players of this game: it asks the game for its Players search", () => {
    const onSearch = vi.fn();
    render(<SimGameHeader game={game} onHub={() => {}} onTeam={() => {}} onMore={() => {}} onSearch={onSearch} />);
    fireEvent.click(screen.getByRole("button", { name: "Search players in this game" }));
    expect(onSearch).toHaveBeenCalled();
  });
});

describe("SimStatusChips", () => {
  it("shows tappable chips that jump to the fixing tab, nothing when clean", () => {
    const onTab = vi.fn();
    const { rerender } = render(<SimStatusChips game={game} onTab={onTab} />);
    fireEvent.click(screen.getByRole("button", { name: /1 lineup issue/ }));
    expect(onTab).toHaveBeenCalledWith("team");
    fireEvent.click(screen.getByRole("button", { name: /1 offer expiring/ }));
    expect(onTab).toHaveBeenCalledWith("trades");
    rerender(<SimStatusChips game={{ ...game, pending: { lineup_warnings: 0, inbox: 0 } } as unknown as SimGame} onTab={onTab} />);
    expect(screen.queryByTestId("sim-status-chips")).toBeNull();
  });
});
