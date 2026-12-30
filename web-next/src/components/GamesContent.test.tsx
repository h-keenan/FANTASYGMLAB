import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GamesContent } from "./GamesContent";
import { api } from "@/lib/api";
import { TERMS } from "@/lib/terms";
import type { GamesPickemResponse, GamesSeasonSimResponse } from "@/lib/api";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/context/ValuationLensContext", () => ({ useValuationLens: () => ({ lens: "Dynasty", lensReady: true, setLens: vi.fn() }) }));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getGamesSeasonSim: vi.fn(),
      postGamesWhatIf: vi.fn(),
      getGamesPickem: vi.fn(),
      postGamesPick: vi.fn(),
      searchLeaguePlayers: vi.fn(),
    },
  };
});

const mine = {
  playoff_probability: 62,
  median_final_wins: 9,
  median_final_losses: 5,
  median_seed: 4,
  clinched: false,
  eliminated: false,
};

function sim(overrides: Partial<GamesSeasonSimResponse> = {}): GamesSeasonSimResponse {
  return {
    ok: true,
    reason: "",
    is_premium: true,
    upsell: null,
    my_roster_id: "1",
    my_team: mine,
    teams: [
      { roster_id: "1", team_name: "Alpha", avatar_url: null, record_label: "5-3", playoff_probability: 62, median_seed: 4, mine: true },
      { roster_id: "2", team_name: "Bravo", avatar_url: null, record_label: "6-2", playoff_probability: 80, median_seed: 2, mine: false },
    ],
    roster: [{ player_id: "10", name: "Sam Starter", position: "WR", team: "KC", injury_status: null, tier: null }],
    weeks_remaining: 6,
    ...overrides,
  };
}

function pickem(overrides: Partial<GamesPickemResponse> = {}): GamesPickemResponse {
  return {
    ok: true,
    available: true,
    reason: "",
    season: "2026",
    current_week: 5,
    weeks: [1, 2, 3, 4, 5],
    week: 5,
    phase: "open",
    matchups: [
      {
        matchup_id: "1",
        teams: [
          { roster_id: "1", team_name: "Alpha", owner_name: "a", avatar_url: null, points: 0 },
          { roster_id: "2", team_name: "Bravo", owner_name: "b", avatar_url: null, points: 0 },
        ],
        my_pick: null,
        winner_roster_id: null,
        correct: null,
      },
    ],
    picked: 0,
    correct: 0,
    graded: 0,
    season_record: { correct: 0, graded: 0 },
    leaderboard: [],
    leaderboard_scope: "league",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

/** League odds, what-if and the leaderboard are CompactModules; open them to assert on their bodies. */
function expandAll() {
  for (const b of document.querySelectorAll('button[aria-expanded="false"][aria-label$=". Expand"]')) fireEvent.click(b);
}

describe("GamesContent season sim", () => {
  it("labels the page with its age when the API served last-known provider data", async () => {
    const stale = new Date(Date.now() - 20 * 60_000).toISOString();
    vi.mocked(api.getGamesSeasonSim).mockResolvedValue(sim({ sleeper_data_as_of: stale }));
    render(<GamesContent leagueId="9" leagueName="Test League" />);
    expect((await screen.findByTestId("freshness-label"))).toHaveTextContent(/League data as of 2\dm ago \(may be behind\)/);
  });

  it("shows my odds and the league table", async () => {
    vi.mocked(api.getGamesSeasonSim).mockResolvedValue(sim());
    render(<GamesContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByTestId("games-odds-note")).toBeInTheDocument();
    expect(screen.getAllByText("62%").length).toBeGreaterThan(0);
    expandAll();
    expect(screen.getAllByText("Bravo").length).toBeGreaterThan(0);
  });

  it("shows the upgrade card instead of the what-if builder for Free", async () => {
    vi.mocked(api.getGamesSeasonSim).mockResolvedValue(
      sim({ is_premium: false, upsell: { title: "See how a move changes your season", body: "Pro feature." } }),
    );
    render(<GamesContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByText("See how a move changes your season")).toBeInTheDocument();
    expect(screen.queryByText("Run what-if")).not.toBeInTheDocument();
  });

  it("runs a what-if for Pro and reports the change", async () => {
    vi.mocked(api.getGamesSeasonSim).mockResolvedValue(sim());
    vi.mocked(api.postGamesWhatIf).mockResolvedValue({
      ok: true,
      reason: "",
      is_premium: true,
      upsell: null,
      baseline: mine,
      scenario: { ...mine, playoff_probability: 71 },
      change: { playoff_probability: 9, median_final_wins: 1, median_seed: -1, within_noise: false },
      factors: [{ label: "Lineup strength", detail: "+20 starter value" }],
    });
    render(<GamesContent leagueId="9" leagueName="Test League" />);
    await screen.findByTestId("games-odds-note");
    expandAll();
    fireEvent.click(await screen.findByRole("button", { name: "Drop" }));
    fireEvent.click(screen.getByRole("button", { name: "Run what-if" }));
    await waitFor(() => expect(api.postGamesWhatIf).toHaveBeenCalledWith("9", { add: [], drop: ["10"] }, "Dynasty"));
    expect(await screen.findByText("Raises your playoff odds by 9.0 points.")).toBeInTheDocument();
    expect(screen.getByText("+20 starter value")).toBeInTheDocument();
  });

  it("never leaves an old what-if result beside a changed selection, and keeps the picks across tab switches", async () => {
    vi.mocked(api.getGamesSeasonSim).mockResolvedValue(sim());
    vi.mocked(api.getGamesPickem).mockResolvedValue(pickem());
    vi.mocked(api.postGamesWhatIf).mockResolvedValue({
      ok: true, reason: "", is_premium: true, upsell: null, baseline: mine, scenario: { ...mine, playoff_probability: 71 },
      change: { playoff_probability: 9, median_final_wins: 1, median_seed: -1, within_noise: false }, factors: [],
    });
    render(<GamesContent leagueId="9" leagueName="Test League" />);
    await screen.findByTestId("games-odds-note");
    expandAll();
    fireEvent.click(await screen.findByRole("button", { name: "Drop" }));
    fireEvent.click(screen.getByRole("button", { name: "Run what-if" }));
    expect(await screen.findByTestId("what-if-result")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dropping" }));
    expect(screen.queryByTestId("what-if-result")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Drop" }));
    fireEvent.click(screen.getByRole("tab", { name: "Pick'em" }));
    await screen.findByRole("button", { name: /Bravo/ });
    fireEvent.click(screen.getByRole("tab", { name: TERMS.whatIfSimulator }));
    expect(screen.getByRole("button", { name: "Dropping" })).toBeInTheDocument();
    expect(api.getGamesSeasonSim).toHaveBeenCalledTimes(1);
  });

  it("finds an add candidate through server search and excludes my roster", async () => {
    vi.mocked(api.getGamesSeasonSim).mockResolvedValue(sim());
    vi.mocked(api.searchLeaguePlayers).mockResolvedValue({
      ok: true,
      players: [
        { player_id: "10", name: "Sam Starter", position: "WR", team: "KC" },
        { player_id: "650", name: "Carson Beck", position: "QB", team: "ARI" },
      ],
    } as never);
    render(<GamesContent leagueId="9" leagueName="Test League" />);
    await screen.findByTestId("games-odds-note");
    expandAll();
    fireEvent.change(await screen.findByLabelText("Search players to add"), { target: { value: "beck" } });
    expect(await screen.findByText("Carson Beck")).toBeInTheDocument();
    expect(api.searchLeaguePlayers).toHaveBeenCalledWith("9", "beck", "Dynasty");
    // Sam Starter is already on the roster, so only appears once (in the Drop list).
    expect(screen.getAllByText("Sam Starter")).toHaveLength(1);
  });

  it("shows an empty state with a next step when the season has not started", async () => {
    vi.mocked(api.getGamesSeasonSim).mockResolvedValue(sim({ reason: "offseason", my_team: null, teams: [] }));
    render(<GamesContent leagueId="9" leagueName="Test League" />);
    expect(await screen.findByText(/Opens once the regular season starts/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to Today" })).toBeInTheDocument();
  });
});

describe("GamesContent pick'em", () => {
  async function openPickem() {
    vi.mocked(api.getGamesSeasonSim).mockResolvedValue(sim());
    render(<GamesContent leagueId="9" leagueName="Test League" />);
    fireEvent.click(await screen.findByRole("tab", { name: "Pick'em" }));
  }

  it("saves a pick optimistically", async () => {
    vi.mocked(api.getGamesPickem).mockResolvedValue(pickem());
    vi.mocked(api.postGamesPick).mockResolvedValue({ ok: true, available: true, reason: "" });
    await openPickem();
    const bravo = await screen.findByRole("button", { name: /Bravo/ });
    fireEvent.click(bravo);
    expect(api.postGamesPick).toHaveBeenCalledWith("9", { week: 5, matchup_id: "1", roster_id: "2" });
    await waitFor(() => expect(screen.getByRole("button", { name: /Bravo/ })).toHaveAttribute("aria-pressed", "true"));
  });

  it("keeps the board on screen with a Retry strip when a week change fails, and retries without a reload", async () => {
    vi.mocked(api.getGamesPickem).mockResolvedValueOnce(pickem()).mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValueOnce(pickem({ week: 4 }));
    await openPickem();
    await screen.findByRole("button", { name: /Bravo/ });
    fireEvent.click(screen.getByRole("button", { name: "Prev" }));
    const strip = await screen.findByTestId("refresh-failed-strip");
    expect(strip).toHaveTextContent(/Couldn't refresh/);
    expect(screen.getByRole("button", { name: /Bravo/ })).toBeInTheDocument();
    expect(screen.queryByText(/Failed to fetch/)).toBeNull();
    fireEvent.click(screen.getByTestId("refresh-failed-strip-retry"));
    await waitFor(() => expect(api.getGamesPickem).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByText("Week 4")).toBeInTheDocument());
  });

  it("disables picking once the week is locked", async () => {
    vi.mocked(api.getGamesPickem).mockResolvedValue(pickem({ phase: "locked" }));
    await openPickem();
    expect(await screen.findByRole("button", { name: /Bravo/ })).toBeDisabled();
  });

  it("shows the dormant state when storage is not set up", async () => {
    vi.mocked(api.getGamesPickem).mockResolvedValue({ ok: true, available: false, reason: "" });
    await openPickem();
    expect(await screen.findByText("Pick'em is not open yet")).toBeInTheDocument();
  });

  it("lists the leaderboard", async () => {
    vi.mocked(api.getGamesPickem).mockResolvedValue(
      pickem({
        phase: "final",
        leaderboard: [
          { rank: 1, roster_id: "2", team_name: "Bravo", owner_name: "b", avatar_url: null, correct: 5, graded: 6, accuracy: 83, mine: false },
        ],
      }),
    );
    await openPickem();
    await screen.findByRole("button", { name: /Pick'em leaderboard/ });
    expandAll();
    expect((await screen.findAllByText("5/6")).length).toBeGreaterThan(0);
  });
});
