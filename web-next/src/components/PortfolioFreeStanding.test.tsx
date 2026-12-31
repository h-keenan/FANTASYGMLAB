import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PortfolioFreeStanding } from "@/components/PortfolioFreeStanding";
import { api } from "@/lib/api";

vi.mock("@/context/ValuationLensContext", () => ({
  useValuationLens: () => ({ lens: "Dynasty", setLens: () => {}, lensReady: true }),
}));
const saved = vi.hoisted(() => ({ value: { rows: [] as { league_id: string; league_name: string }[], status: "ready", reload: vi.fn() } }));
vi.mock("@/lib/useSavedLeagues", () => ({ useSavedLeagues: () => saved.value }));
const slotsMock = vi.hoisted(() => ({ value: { slots: { kind: "unknown" } as unknown, reload: vi.fn() } }));
vi.mock("@/lib/useLeagueSlots", () => ({ useLeagueSlots: () => slotsMock.value }));
vi.mock("@/lib/api", () => ({ api: { getDashboard: vi.fn(), restoreSavedLeague: vi.fn() } }));

const view = () =>
  render(
    <PortfolioFreeStanding>
      <p>Pro box</p>
    </PortfolioFreeStanding>,
  );

beforeEach(() => {
  saved.value = { rows: [], status: "ready", reload: vi.fn() };
  slotsMock.value = { slots: { kind: "unknown" }, reload: vi.fn() };
});

describe("PortfolioFreeStanding", () => {
  it("no saved league: offers Connect and the sample league instead of the Pro box", () => {
    view();
    expect(screen.getByRole("link", { name: "Connect a league" })).toHaveAttribute("href", "/connect-league");
    expect(screen.getByTestId("sample-league-link")).toBeInTheDocument();
    expect(screen.queryByText("Pro box")).toBeNull();
  });

  it("one saved league: shows it by name and the Pro box, never 'No saved league yet'", async () => {
    saved.value = { ...saved.value, rows: [{ league_id: "1", league_name: "Test League" }] };
    vi.mocked(api.getDashboard).mockResolvedValue({ team_snapshot: { wins: 1, losses: 0, ties: 0, power_rank: 1, franchise_rank: 2 } } as never);
    view();
    expect(await screen.findByText("Test League")).toBeInTheDocument();
    expect(screen.getByText("Pro box")).toBeInTheDocument();
    expect(screen.queryByText("No saved league yet")).toBeNull();
  });

  it("says neither until the read has answered", () => {
    saved.value = { ...saved.value, status: "loading" };
    view();
    expect(screen.queryByText("No saved league yet")).toBeNull();
    expect(screen.queryByText("Pro box")).toBeNull();
  });

  it("a failed read says so with Try again, never that there is no league", () => {
    saved.value = { ...saved.value, status: "error" };
    view();
    expect(screen.queryByText("No saved league yet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(saved.value.reload).toHaveBeenCalledTimes(1);
  });

  it("the standing card opens the league", async () => {
    saved.value = { ...saved.value, rows: [{ league_id: "1", league_name: "Test League" }] };
    vi.mocked(api.getDashboard).mockResolvedValue({ team_snapshot: { wins: 1, losses: 0, ties: 0, power_rank: 1, franchise_rank: 2 } } as never);
    view();
    expect(await screen.findByRole("link", { name: "Open league" })).toHaveAttribute("href", "/dashboard/1?name=Test%20League");
  });

  it("holds the standing's place while it loads, so the Pro box never sits beside an empty half page", () => {
    saved.value = { ...saved.value, rows: [{ league_id: "1", league_name: "Test League" }] };
    vi.mocked(api.getDashboard).mockReturnValue(new Promise(() => {}));
    view();
    expect(screen.getByRole("status", { name: "Loading your standing" })).toBeInTheDocument();
  });

  it("an account whose only league is archived says so and restores it, never 'No saved league yet'", async () => {
    slotsMock.value = { slots: { kind: "full", cap: 1, used: 1, isPro: false, leagues: [{ league_id: "9", league_name: "Stinkus", archived: true }] }, reload: vi.fn() };
    vi.mocked(api.restoreSavedLeague).mockResolvedValue({ ok: true, reason: "" });
    view();
    expect(screen.getByText("Stinkus is archived")).toBeInTheDocument();
    expect(screen.queryByText("No saved league yet")).toBeNull();
    expect(screen.queryByText("Pro box")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Restore Stinkus" }));
    await vi.waitFor(() => expect(saved.value.reload).toHaveBeenCalled());
    expect(api.restoreSavedLeague).toHaveBeenCalledWith("9");
  });

  it("a league with no team of yours says so and still opens", async () => {
    saved.value = { ...saved.value, rows: [{ league_id: "1", league_name: "Test League" }] };
    vi.mocked(api.getDashboard).mockResolvedValue({ team_snapshot: null } as never);
    view();
    expect(await screen.findByText("No standing yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open league" })).toHaveAttribute("href", "/dashboard/1?name=Test%20League");
  });
});
