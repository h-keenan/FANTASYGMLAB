import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FantasySimContent } from "./FantasySimContent";
import { api, ApiError } from "@/lib/api";
import type { SimForecast, SimForecastResponse } from "@/lib/simPresentation";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getSimForecast: vi.fn(), getSimLeagueTeams: vi.fn() } };
});

const forecast: SimForecast = {
  samples: 80,
  start_week: 10,
  regular_season_end: 14,
  weeks_remaining: 5,
  team: { team_id: "1", name: "Mine" },
  current: { wins: 5, losses: 4, ties: 0 },
  odds: { playoffs: 0.62, title: 0.09, playoff_spots: 6 },
  record: { wins: 9, losses: 5, projected: "9-5", games: 14 },
  finish: { median: 4, teams: 12 },
  swing_factors: [
    { kind: "game", week: 11, title: "Week 11 vs Theirs", detail: "Winning this one is worth about 35 points of playoff odds compared with losing it.", playoff_delta: 0.35, title_delta: 0.05, small: false },
    { kind: "waiver", title: "Work the waiver wire: Pickup Guy (WR)", detail: "Pickups like this lift your playoff odds.", playoff_delta: 0.06, title_delta: 0, small: false, players: ["Pickup Guy (WR)"] },
    { kind: "trade", title: "Make a trade: get Star (RB)", detail: "Too small to measure.", playoff_delta: null, title_delta: null, small: true, players: ["Star (RB)"] },
  ],
};
const ok: SimForecastResponse = { ok: true, reason: "", is_premium: true, forecast, notes: ["bye_weeks_unavailable"], mode: "remaining", as_of: "2026-11-12T12:00:00+00:00" };

describe("FantasySimContent (Season Forecast forecast)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("shows the Pro upsell when the server says premium_required", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValue({ ok: true, reason: "premium_required", is_premium: false, upsell: { title: "Unlock Season Forecast", body: "Pro only." } });
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByText("Unlock Season Forecast")).toBeInTheDocument();
  });

  it("shows a coming-soon state when the sim routes 404", async () => {
    vi.mocked(api.getSimForecast).mockRejectedValue(new ApiError(404, "Not found"));
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByText("Season Forecast is not available right now")).toBeInTheDocument();
  });

  it("shows an error with retry for a real failure", async () => {
    vi.mocked(api.getSimForecast).mockRejectedValue(new ApiError(500, "Boom"));
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByText("Boom")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("renders the one-tap forecast with no strategy controls, scope copy and a game card", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValue(ok);
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByLabelText("Playoff odds 62%")).toBeInTheDocument();
    expect(api.getSimForecast).toHaveBeenCalledWith("9");
    expect(screen.getByText(/rest of season \(5 games left\)/)).toBeInTheDocument();
    expect(screen.getByText(/on current rosters/)).toBeInTheDocument();
    expect(screen.getByText("9-5")).toBeInTheDocument();
    expect(screen.getByText("Championship odds")).toBeInTheDocument();
    expect(screen.getByText("Week 11 vs Theirs")).toBeInTheDocument();
    expect(screen.getByText(/Work the waiver wire/)).toBeInTheDocument();
    expect(screen.getByText("Small effect")).toBeInTheDocument();
    expect(screen.queryByText("Where you finish")).toBeNull();
    expect(screen.queryByRole("slider")).toBeNull();
    expect(screen.queryByRole("button", { name: /run simulation/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Play Fantasy Sim" })).toHaveAttribute("href", "/gm-game");
    expect(screen.getByText("Bye weeks could not be loaded, so no player is on bye.")).toBeInTheDocument();
  });

  it("explains a not-ready reason instead of failing silently", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValue({ ok: true, reason: "season_complete" });
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/regular season is over/);
  });

  it("refreshes the forecast on demand", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValue(ok);
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    fireEvent.click(await screen.findByRole("button", { name: "Refresh forecast" }));
    await screen.findByLabelText("Playoff odds 62%");
    expect(api.getSimForecast).toHaveBeenCalledTimes(2);
  });

  it("a tap the instant the forecast is drawn keeps it on screen", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValueOnce(ok).mockReturnValue(new Promise(() => {}) as never);
    // Taps inside the commit that first draws the button, before any passive effect has run.
    let tapped = false;
    function TapOnDraw() {
      useLayoutEffect(() => {
        const look = new MutationObserver(() => {
          const button = [...document.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").includes("Refresh forecast"));
          if (!button || tapped) return;
          tapped = true;
          button.click();
        });
        look.observe(document.body, { childList: true, subtree: true });
        return () => look.disconnect();
      }, []);
      return null;
    }
    const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const before = env.IS_REACT_ACT_ENVIRONMENT;
    render(<><TapOnDraw /><FantasySimContent leagueId="9" leagueName="Test League" /></>);
    env.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      await waitFor(() => expect(api.getSimForecast).toHaveBeenCalledTimes(2));
      expect(screen.getByLabelText("Playoff odds 62%")).toBeInTheDocument();
    } finally {
      env.IS_REACT_ACT_ENVIRONMENT = before;
    }
  });

  it("Refresh forecast spins while the slow read runs, keeps the forecast on screen, and a second tap does not start another read", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValueOnce(ok);
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    const button = await screen.findByRole("button", { name: "Refresh forecast" });
    let finish!: (v: typeof ok) => void;
    vi.mocked(api.getSimForecast).mockReturnValueOnce(new Promise((resolve) => { finish = resolve as never; }) as never);
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh forecast" })).toHaveAttribute("aria-busy", "true"));
    expect(screen.getByLabelText("Playoff odds 62%")).toBeInTheDocument();
    expect(api.getSimForecast).toHaveBeenCalledTimes(2);
    await act(async () => { finish(ok); });
    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh forecast" })).not.toHaveAttribute("aria-busy", "true"));
  });
});

describe("FantasySimContent (team not resolved)", () => {
  const teams = {
    ok: true,
    reason: "",
    league_id: "9",
    you_roster_id: null,
    teams: [
      { roster_id: "1", team_name: "King Titus", owner_name: "lukamagic", avatar_url: "", wins: 3, losses: 2, ties: 0, points_for: 500, rank: 1, is_you: false },
      { roster_id: "2", team_name: "The Very Long Team Name That Must Not Be Cut Off", owner_name: "thekid", avatar_url: "", wins: 2, losses: 3, ties: 0, points_for: 480, rank: 2, is_you: false },
    ],
  };

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(api.getSimLeagueTeams).mockResolvedValue(teams);
  });

  it("shows a team picker and no promo or dead-end retry when the team is not found", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValue({ ok: true, reason: "team_not_found" });
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByText("Which team is yours?")).toBeInTheDocument();
    expect(screen.getByText("The Very Long Team Name That Must Not Be Cut Off (thekid)")).toBeInTheDocument();
    expect(screen.queryByText(/Play Fantasy Sim/)).toBeNull();
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
  });

  it("asks again with the tapped team and remembers it", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValueOnce({ ok: true, reason: "team_not_found" }).mockResolvedValue(ok);
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    fireEvent.click(await screen.findByTestId("sim-team-1"));
    await screen.findByLabelText("Playoff odds 62%");
    expect(api.getSimForecast).toHaveBeenLastCalledWith("9", "1");
  });

  it("says Sleeper could not be reached for a lookup failure, with retry and no promo", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValue({ ok: true, reason: "team_lookup_failed" });
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not reach Sleeper to find your team");
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument(); // the page keeps its title above the failure
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(screen.queryByText(/Play Fantasy Sim/)).toBeNull();
    expect(api.getSimLeagueTeams).not.toHaveBeenCalled();
  });

  it("keeps the promo off other failures and on for honest not-yet states", async () => {
    vi.mocked(api.getSimForecast).mockResolvedValue({ ok: true, reason: "league_unavailable" });
    const first = render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    await screen.findByRole("alert");
    expect(screen.queryByText(/Play Fantasy Sim/)).toBeNull();
    first.unmount();
    vi.mocked(api.getSimForecast).mockResolvedValue({ ok: true, reason: "season_complete" });
    render(<FantasySimContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByRole("link", { name: "Play Fantasy Sim" })).toBeInTheDocument();
  });
});
