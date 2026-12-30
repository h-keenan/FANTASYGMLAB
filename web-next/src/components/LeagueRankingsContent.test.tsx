import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { collapsedModuleProblems } from "@/components/ui/assertCompactInformative";

import { LeagueRankingsContent } from "./LeagueRankingsContent";
import type { LeagueTeamRankingsResponse, PlayoffOddsResponse, TeamRanking } from "@/lib/api";
import { api } from "@/lib/api";

const proState: { value: boolean | null } = { value: null };
vi.mock("@/lib/useIsPro", () => ({ useIsPro: () => proState.value }));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getLeaguePlayoffOdds: vi.fn(),
    },
  };
});

function team(overrides: Partial<TeamRanking>): TeamRanking {
  return {
    roster_id: "1",
    team_name: "Dynasty Overlords",
    owner_name: "coridian_",
    owner_username: "coridian_",
    avatar_url: null,
    wins: 7,
    losses: 2,
    ties: 0,
    record_label: "7-2",
    points_for: 1200.4,
    points_against: 1050.1,
    standing_rank: 1,
    win_pct_label: "77.8%",
    points_for_label: "1,200.4",
    points_against_label: "1,050.1",
    playoff_status: "Playoff seed #1",
    on_playoff_line: false,
    power_rank: 1,
    power_rank_tied: false,
    power_score: 8800,
    franchise_rank: 2,
    franchise_rank_tied: false,
    franchise_score: 9200,
    draft_capital_rank: 3,
    draft_capital_rank_tied: false,
    draft_capital_score: 450,
    pick_count: 8,
    first_rounders: 2,
    starter_rank: 1,
    starter_rank_tied: false,
    starter_score: 6400,
    bench_rank: 4,
    bench_rank_tied: false,
    bench_score: 2400,
    age_rank: 5,
    age_rank_tied: false,
    average_age: 25.4,
    strategy: "contender",
    strategy_label: "Contender",
    archetype: "juggernaut",
    archetype_label: "Juggernaut",
    archetype_explanation: null,
    archetype_strengths: [],
    archetype_risks: [],
    archetype_recommendations: [],
    trade_tendency: "Neutral",
    transaction_activity_count: 4,
    firsts_acquired: 1,
    firsts_sent: 0,
    current_streak: 2,
    team_badges: ["Hot Streak"],
    injured_starters: 0,
    health_flag: "Stable",
    ...overrides,
  };
}

const BASE_RESPONSE: LeagueTeamRankingsResponse = {
  ok: true,
  teams: [team({}), team({ roster_id: "2", team_name: "Rival Squad", power_rank: 2, standing_rank: 2 })],
  reason: "",
  standings_available: true,
  standings_message: "",
  season: "2026",
  week_label: "Through Week 9",
  playoff_teams: 6,
};

describe("LeagueRankingsContent", () => {
  beforeEach(() => window.localStorage.clear());
  it("renders the league name and every board's section heading", () => {
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);

    // The redesign: one large title, a Standings / Power switch and a "Top 3 and you" list replace the Standings and
    // Roster Power Rankings modules; the other boards keep their modules.
    expect(screen.getByRole("heading", { name: "Rankings" })).toBeInTheDocument();
    expect(screen.getByText("Top 3 and you")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Standings" })).toBeInTheDocument();
    expect(screen.getByText("Playoff Odds")).toBeInTheDocument();
    expect(screen.getByText("Franchise Value")).toBeInTheDocument();
    expect(screen.getByText("Draft Capital")).toBeInTheDocument();
    expect(screen.getByText("Starter Quality")).toBeInTheDocument();
    expect(screen.getByText("Bench Depth")).toBeInTheDocument();
    expect(screen.getAllByText("Dynasty Overlords").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Rival Squad").length).toBeGreaterThan(0);
  });

  it("opens each remaining rank board on the top three and expands on tap", () => {
    const teams = Array.from({ length: 8 }, (_, i) =>
      team({ roster_id: String(i + 1), team_name: `Team ${i + 1}`, power_rank: i + 1, franchise_rank: i + 1, draft_capital_rank: i + 1, starter_rank: i + 1, bench_rank: i + 1, age_rank: i + 1, average_age: 24 + i, standing_rank: i + 1 }),
    );
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={{ ...BASE_RESPONSE, teams }} />);
    // Boards are compact modules that summarise the leader and score gap (their own rank lives in the hero) until tapped.
    expect(collapsedModuleProblems(document.body)).toEqual([]);
    for (const header of screen.getAllByRole("button", { expanded: false }).filter((b) => /\. Expand$/.test(b.getAttribute("aria-label") ?? ""))) fireEvent.click(header);
    const buttons = screen.getAllByRole("button", { name: "Show all 8 teams" });
    expect(buttons).toHaveLength(5); // Roster Power moved into the top-3 list above
    expect(screen.queryAllByText("Team 8")).toHaveLength(0);
    fireEvent.click(buttons[0]);
    expect(screen.getAllByText("Team 8")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Show top 3" })).toBeInTheDocument();
  });

  it("has an anchored Roster Age board (the target of every Avg Age tile) with ages to one decimal", () => {
    const teams = Array.from({ length: 4 }, (_, i) => team({ roster_id: String(i + 1), team_name: `Team ${i + 1}`, age_rank: i + 1, average_age: 24.25 + i }));
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={{ ...BASE_RESPONSE, teams }} myRosterId="1" />);
    const board = screen.getByTestId("rank-board-age");
    expect(board).toHaveAttribute("id", "board-age");
    expect(board).toHaveTextContent("Roster Age");
    expect(within(board).getByTestId("compact-summary")).toHaveTextContent("You lead · 24.3");
    fireEvent.click(within(board).getByRole("button", { name: /^Roster Age:/ }));
    expect(board).toHaveTextContent("24.3");
    expect(document.getElementById("your-standing")).not.toBeNull();
  });

  it("ends with next-step links instead of a dead end", () => {
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    expect(screen.getByRole("link", { name: /See trade ideas/ })).toHaveAttribute("href", "/trade-hub/L1?name=My%20League");
    expect(screen.getByRole("link", { name: /Check your lineup/ })).toHaveAttribute("href", "/matchup/L1?name=My%20League");
  });

  it("shows the not-ready message instead of boards when there are no teams", () => {
    const empty: LeagueTeamRankingsResponse = { ...BASE_RESPONSE, teams: [], reason: "no_rankings_data" };
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={empty} />);

    expect(screen.getByText(/don't have enough roster data/)).toBeInTheDocument();
    expect(screen.queryByText("Top 3 and you")).not.toBeInTheDocument();
  });

  it("shows the Standings not-ready message when standings_available is false", () => {
    const notReady: LeagueTeamRankingsResponse = {
      ...BASE_RESPONSE,
      standings_available: false,
      standings_message: "Standings will populate once regular-season results are available.",
    };
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={notReady} />);
    fireEvent.click(screen.getByRole("tab", { name: "Standings" }));

    expect(screen.getByText("Standings will populate once regular-season results are available.")).toBeInTheDocument();
  });

  it("gates Playoff Odds behind an explicit tap and renders results once calculated", async () => {
    const oddsResponse: PlayoffOddsResponse = {
      ok: true,
      reason: "",
      teams: [
        {
          roster_id: "1",
          team_name: "Dynasty Overlords",
          owner_name: "coridian_",
          avatar_url: null,
          record_label: "7-2",
          playoff_probability: 92.4,
          median_final_wins: 11,
          median_final_losses: 3,
          median_seed: 1,
          remaining_games: 5,
          clinched: false,
          eliminated: false,
        },
      ],
      weeks_remaining: 5,
      slope_fitted: true,
    };
    vi.mocked(api.getLeaguePlayoffOdds).mockResolvedValue(oddsResponse);

    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);

    const button = screen.getByRole("button", { name: "Calculate playoff odds" });
    expect(api.getLeaguePlayoffOdds).not.toHaveBeenCalled();

    fireEvent.click(button);

    await waitFor(() => expect(screen.getByText("92%")).toBeInTheDocument());
    expect(api.getLeaguePlayoffOdds).toHaveBeenCalledWith("L1", "Dynasty");
  });

  it("a non-Dynasty league sends its own lens with the Playoff Odds read", async () => {
    vi.mocked(api.getLeaguePlayoffOdds).mockResolvedValue({ ok: true, reason: "offseason", teams: [] });
    render(<LeagueRankingsContent lens="Non-Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    fireEvent.click(screen.getByRole("button", { name: "Calculate playoff odds" }));
    await waitFor(() => expect(api.getLeaguePlayoffOdds).toHaveBeenCalledWith("L1", "Non-Dynasty"));
  });

  it("changing the lens drops the old answer and reads again under the new lens", async () => {
    vi.mocked(api.getLeaguePlayoffOdds).mockResolvedValue({ ok: true, reason: "offseason", teams: [] });
    const { rerender } = render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    fireEvent.click(screen.getByRole("button", { name: "Calculate playoff odds" }));
    await screen.findByText("Playoff odds will be available once the regular season begins.");
    rerender(<LeagueRankingsContent lens="Non-Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    expect(screen.queryByText("Playoff odds will be available once the regular season begins.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Calculate playoff odds" }));
    await waitFor(() => expect(api.getLeaguePlayoffOdds).toHaveBeenLastCalledWith("L1", "Non-Dynasty"));
  });

  it("a failed Playoff Odds run keeps a Try again that runs it again", async () => {
    vi.mocked(api.getLeaguePlayoffOdds).mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true, reason: "offseason", teams: [] });
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    fireEvent.click(screen.getByRole("button", { name: "Calculate playoff odds" }));
    const retry = await screen.findByRole("button", { name: /try again/i });
    fireEvent.click(retry);
    await waitFor(() => expect(api.getLeaguePlayoffOdds).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Playoff odds will be available once the regular season begins.")).toBeInTheDocument();
  });

  it("labels Playoff Odds with its age when the API served last-known provider data, and not otherwise", async () => {
    const stale = new Date(Date.now() - 20 * 60_000).toISOString();
    vi.mocked(api.getLeaguePlayoffOdds).mockResolvedValue({ ok: true, reason: "offseason", teams: [], sleeper_data_as_of: stale });
    const { unmount } = render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    fireEvent.click(screen.getByRole("button", { name: "Calculate playoff odds" }));
    await waitFor(() => expect(screen.getByTestId("freshness-label")).toHaveTextContent(/League data as of 2\dm ago \(may be behind\)/));
    unmount();

    vi.mocked(api.getLeaguePlayoffOdds).mockResolvedValue({ ok: true, reason: "offseason", teams: [] });
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    fireEvent.click(screen.getByRole("button", { name: "Calculate playoff odds" }));
    await waitFor(() =>
      expect(screen.getByText("Playoff odds will be available once the regular season begins.")).toBeInTheDocument(),
    );
    expect(screen.queryByTestId("freshness-label")).toBeNull();
  });

  it("shows a reason message instead of rows when playoff odds aren't ready", async () => {
    vi.mocked(api.getLeaguePlayoffOdds).mockResolvedValue({ ok: true, reason: "offseason", teams: [] });

    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    fireEvent.click(screen.getByRole("button", { name: "Calculate playoff odds" }));

    await waitFor(() =>
      expect(screen.getByText("Playoff odds will be available once the regular season begins.")).toBeInTheDocument(),
    );
  });

  it("shows the Pro lock at once for a confirmed Free account, before any Calculate tap", () => {
    proState.value = false;
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    expect(screen.queryByRole("button", { name: "Calculate playoff odds" })).toBeNull();
    expect(screen.getByText("Your real shot at the playoffs")).toBeInTheDocument();
    expect(api.getLeaguePlayoffOdds).not.toHaveBeenCalled();
  });

  it("keeps the Calculate button while the plan is unknown or Pro", () => {
    proState.value = null;
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    expect(screen.getByRole("button", { name: "Calculate playoff odds" })).toBeInTheDocument();
  });

  it("lays out for desktop as the hero and list, then the rank boards in a full-width grid row, in DOM order", () => {
    render(<LeagueRankingsContent lens="Dynasty" leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    const main = screen.getByRole("main");
    expect(main).toHaveClass("page-shell-desk");
    const desk = main.querySelector(".desk") as HTMLElement;
    expect(desk.querySelector(":scope > .desk-main")).not.toBeNull();
    const foot = desk.querySelector(":scope > .desk-foot") as HTMLElement;
    expect(foot.querySelector(".desk-grid")).not.toBeNull();
    expect(Array.from(foot.querySelectorAll("[data-testid^='rank-board-']")).map((el) => el.getAttribute("data-testid"))).toEqual([
      "rank-board-franchise",
      "rank-board-draft_capital",
      "rank-board-starter",
      "rank-board-bench",
      "rank-board-age",
    ]);
  });
});
