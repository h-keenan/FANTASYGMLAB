import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayersContent } from "./PlayersContent";
import { api } from "@/lib/api";
import type {
  DraftPickAsset,
  LeagueIdpValuesResponse,
  LeagueRankingsResponse,
  RankedPlayer,
  RankedPlayerStat,
} from "@/lib/api";

/** Finds the one <select> among every combobox on the page whose options
 * include `optionText` — robust against new sort/filter controls shifting
 * positional indices, unlike `getAllByRole("combobox")[n]`. */
function selectWithOption(optionText: string): HTMLElement {
  const match = screen.getAllByRole("combobox").find((select) => within(select).queryByText(optionText));
  if (!match) throw new Error(`No <select> found with an option "${optionText}"`);
  return match;
}

/** Taps a position in the one position strip. */
function pickPosition(label: string) {
  fireEvent.click(within(screen.getByRole("tablist", { name: "Position" })).getByRole("tab", { name: label }));
}

/** Sorts with the select above the list. */
function sortBy(label: string) {
  fireEvent.change(screen.getByRole("combobox", { name: "Sort players" }), { target: { value: screen.getByRole("option", { name: label }).getAttribute("value") } });
}

/** Opens the Filters sheet, taps the given chips (radio options) and commits with Apply. */
function applyFilters(...chips: string[]) {
  fireEvent.click(screen.getByRole("button", { name: /^Filters/ }));
  for (const chip of chips) fireEvent.click(screen.getByRole("radio", { name: chip }));
  fireEvent.click(screen.getByRole("button", { name: /^(Apply|Show \d+ results?)$/ }));
}

function pick(overrides: Partial<DraftPickAsset>): DraftPickAsset {
  return {
    pick_id: "2027:1:1",
    label: "2027 1st",
    score: 4200,
    season: 2027,
    round: 1,
    original_roster_id: "1",
    owner_roster_id: "1",
    original_team_name: "Dynasty Overlords",
    owner_team_name: "Dynasty Overlords",
    pick_tier: "Pro",
    projected_pick_range: "Picks 1-4",
    projection_confidence: 0.72,
    ...overrides,
  };
}

function player(overrides: Partial<RankedPlayer>): RankedPlayer {
  return {
    player_id: "p1",
    name: "Alpha Receiver",
    position: "WR",
    team: "SF",
    age: 22,
    status: "Active",
    injury_status: null,
    tier: "starter",
    score: 1500,
    overall_rank: 1,
    position_rank: 1,
    rank_unavailable_reason: null,
    opportunity_label: null,
    overall_rating: 90,
    ...overrides,
  };
}

const DATA: LeagueRankingsResponse = {
  ok: true,
  players: [
    player({ player_id: "a", name: "Alpha Receiver", position: "WR", age: 22, injury_status: null }),
    player({ player_id: "b", name: "Beta Back", position: "RB", age: 30, injury_status: "Questionable", score: 1200 }),
    player({ player_id: "c", name: "Gamma Kicker", position: "K", age: 26, status: "Inactive", score: 800 }),
  ],
};


/** Rows are inline accordions: open every row (one at a time is the user rule, so this clicks each in turn and keeps the last open). */
function expandRow(index = 0) {
  const rows = screen.getAllByTestId("player-accordion-row");
  fireEvent.click(rows[index].querySelector("button[aria-expanded]") as HTMLElement);
}

describe("PlayersContent", () => {
  it("renders every player in the pool by default", () => {
    render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);

    expect(screen.getByRole("heading", { name: "Players" })).toBeInTheDocument();
    expect(screen.getByText("Alpha Receiver")).toBeInTheDocument();
    expect(screen.getByText("Beta Back")).toBeInTheDocument();
    expect(screen.getByText("Gamma Kicker")).toBeInTheDocument();
    expect(screen.getByText("3 players")).toBeInTheDocument();
  });

  it("filters by search text", () => {
    render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);

    fireEvent.click(screen.getByRole("button", { name: "Search players" }));
    fireEvent.change(screen.getByLabelText("Search players"), { target: { value: "beta" } });

    expect(screen.getByText("Beta Back")).toBeInTheDocument();
    expect(screen.queryByText("Alpha Receiver")).not.toBeInTheDocument();
    expect(screen.getByText("1 player")).toBeInTheDocument();
  });

  it("filters by position", () => {
    render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);

    // Position is the one strip under the controls row.
    pickPosition("K");
    expect(screen.getByText("Gamma Kicker")).toBeInTheDocument();
    expect(screen.queryByText("Alpha Receiver")).not.toBeInTheDocument();
  });

  it("links each row's Compare CTA into Player Compare with the right player id", () => {
    render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);

    expandRow(0);
    const links = screen.getAllByRole("link", { name: /Compare/ });
    expect(links[0]).toHaveAttribute("href", "/player-compare/league1?a=a&name=Dynasty%20Overlords");
  });

  describe("searching the whole pool", () => {
    afterEach(() => vi.restoreAllMocks());

    it("says Searching while the server search runs, never No players match", () => {
      vi.spyOn(api, "searchLeaguePlayers").mockReturnValue(new Promise(() => {}));
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);
      fireEvent.click(screen.getByRole("button", { name: "Search players" }));
      fireEvent.change(screen.getByLabelText("Search players"), { target: { value: "nonexistent" } });
      expect(screen.getByText("Searching...")).toBeInTheDocument();
      expect(screen.queryByText(/^No players named/)).not.toBeInTheDocument();
    });

    it("says the search failed instead of claiming nothing matches", async () => {
      vi.spyOn(api, "searchLeaguePlayers").mockRejectedValue(new Error("offline"));
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);
      fireEvent.click(screen.getByRole("button", { name: "Search players" }));
      fireEvent.change(screen.getByLabelText("Search players"), { target: { value: "nonexistent" } });
      expect(await screen.findByText(/Couldn't search every player/, undefined, { timeout: 2000 })).toBeInTheDocument();
      expect(screen.queryByText(/^No players named/)).not.toBeInTheDocument();
    });

    it("shows the empty-filter message once the search answered with nothing", async () => {
      vi.spyOn(api, "searchLeaguePlayers").mockResolvedValue({ ...DATA, players: [] });
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);
      fireEvent.click(screen.getByRole("button", { name: "Search players" }));
      fireEvent.change(screen.getByLabelText("Search players"), { target: { value: "nonexistent" } });
      expect(await screen.findByText("No players named \u201cnonexistent\u201d", undefined, { timeout: 2000 })).toBeInTheDocument();
    });
  });

  it("reaches players past the first 60 with Show more", () => {
    const many = Array.from({ length: 130 }, (_, i) => player({ player_id: `m${i}`, name: `Player ${i}`, overall_rank: i + 1, score: 5000 - i }));
    // By text: a role query names every button of 130 rows and runs past the time limit on a slow machine.
    const more = () => screen.queryByText(/^Show \d+ more$/)?.closest("button") ?? null;
    render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={{ ...DATA, players: many }} />);
    expect(screen.getByText("130 players")).toBeInTheDocument();
    expect(more()).toHaveTextContent("Show 60 more");
    fireEvent.click(more()!);
    expect(more()).toHaveTextContent("Show 10 more");
    fireEvent.click(more()!);
    expect(more()).toBeNull();
    expect(screen.getByText("130 players")).toBeInTheDocument();
  });

  it("hides the picks module and roster-status facet when no picks or rosters are given", () => {
    render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);

    expect(screen.queryByText("Draft picks")).not.toBeInTheDocument();
    expect(screen.queryByText("Any roster status")).not.toBeInTheDocument();
  });

  describe("Picks module", () => {
    const PICKS: DraftPickAsset[] = [
      pick({ pick_id: "2027:1:1", owner_team_name: "Dynasty Overlords" }),
      pick({ pick_id: "2028:1:1", season: 2028, owner_roster_id: "2", owner_team_name: "Rival Squad", label: "2028 1st" }),
    ];

    beforeEach(() => window.localStorage.clear());

    it("keeps the players list and adds one collapsed module whose summary carries real pick data", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} picks={PICKS} />);

      expect(screen.getByText("Alpha Receiver")).toBeInTheDocument();
      const picksModule = screen.getByRole("button", { name: /^Draft picks: 2 picks · 2027-2028/ });
      expect(picksModule).toBeInTheDocument();
      // The single tab row is the family strip: no Players | Picks toggle.
      expect(screen.queryByRole("tab", { name: "Picks" })).not.toBeInTheDocument();
      expect(screen.queryByText("2028 1st")).not.toBeInTheDocument();
    });

    it("expands to every pick, grouped by season with owner context", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} picks={PICKS} />);

      fireEvent.click(screen.getByRole("button", { name: /^Draft picks:/ }));

      expect(screen.getByText("2027 1st")).toBeInTheDocument();
      expect(screen.getByText("2028 1st")).toBeInTheDocument();
      expect(screen.getByText(/Rival Squad/)).toBeInTheDocument();
    });
  });

  describe("roster-status facet", () => {
    const ROSTERS = [
      { roster_id: 1, players: ["a"] },
      { roster_id: 2, players: ["b"] },
    ];

    it("stays hidden without roster data even when picks are present", () => {
      render(
        <PlayersContent
          leagueId="league1"
          leagueName="Dynasty Overlords"
          data={DATA}
          picks={[pick({})]}
        />,
      );

      expect(screen.queryByText("Any roster status")).not.toBeInTheDocument();
    });

    it("filters to rostered players using the union of every roster's players array", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} rosters={ROSTERS} />);

      applyFilters("Rostered");

      expect(screen.getByText("Alpha Receiver")).toBeInTheDocument();
      expect(screen.getByText("Beta Back")).toBeInTheDocument();
      expect(screen.queryByText("Gamma Kicker")).not.toBeInTheDocument();
    });

    it("filters to available (unrostered) players", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} rosters={ROSTERS} />);

      applyFilters("Available");

      expect(screen.queryByText("Alpha Receiver")).not.toBeInTheDocument();
      expect(screen.queryByText("Beta Back")).not.toBeInTheDocument();
      expect(screen.getByText("Gamma Kicker")).toBeInTheDocument();
    });
  });

  describe("Madden-style stat sort", () => {
    function statsPlayer(overrides: Partial<RankedPlayer>, stats: RankedPlayerStat[]): RankedPlayer {
      return player({ ...overrides, stats });
    }

    const WITH_STATS: LeagueRankingsResponse = {
      ok: true,
      players: [
        statsPlayer(
          { player_id: "a", name: "Alpha Receiver", position: "WR", score: 900, overall_rating: 70 },
          [
            { key: "targets", label: "Targets", value: 60, format: "count", percentile: 40 },
            { key: "rec_yards", label: "Rec Yards", value: 600, format: "yards", percentile: 35 },
          ],
        ),
        statsPlayer(
          { player_id: "b", name: "Beta Receiver", position: "WR", score: 700, overall_rating: 95 },
          [
            { key: "targets", label: "Targets", value: 150, format: "count", percentile: 99 },
            { key: "rec_yards", label: "Rec Yards", value: 1400, format: "yards", percentile: 97 },
          ],
        ),
      ],
    };

    it("defaults to sorting by Value (the server's existing order) and hides the Raw/Percentile toggle", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={WITH_STATS} />);

      const rows = screen.getAllByText(/Receiver$/).map((el) => el.textContent);
      expect(rows).toEqual(["Alpha Receiver", "Beta Receiver"]);
      expect(screen.queryByText("Raw")).not.toBeInTheDocument();
      expect(screen.queryByText("Percentile")).not.toBeInTheDocument();
    });

    it("offers every stat the visible pool carries, and re-sorts the board by raw value when picked", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={WITH_STATS} />);

      sortBy("Rec Yards");

      // Beta has the higher Rec Yards total (1400 vs 600) despite a lower
      // Value score — the stat sort, not the server's default order, wins.
      const rows = screen.getAllByText(/Receiver$/).map((el) => el.textContent);
      expect(rows).toEqual(["Beta Receiver", "Alpha Receiver"]);
      expandRow(0);
      expect(screen.getByText("1400")).toBeInTheDocument();
      expandRow(1);
      expect(screen.getByText("600")).toBeInTheDocument();
    });

    it("switches to percentile mode and re-sorts/re-displays by the stat's position-group percentile", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={WITH_STATS} />);

      sortBy("Rec Yards");
      applyFilters("Percentile");

      expandRow(0);
      expect(screen.getByText("97th")).toBeInTheDocument();
      expandRow(1);
      expect(screen.getByText("35th")).toBeInTheDocument();
    });
  });

  describe("Add to Trade quick-add", () => {
    it("deep-links each row into Trade Analyzer with ?playerId=, same convention as Waivers/Trade Hub", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} />);

      expandRow(0);
      const links = screen.getAllByRole("link", { name: "Add to trade" });
      expect(links[0]).toHaveAttribute(
        "href",
        "/trade-analyzer/league1?name=Dynasty+Overlords&playerId=a",
      );
    });
  });

  describe("IDP leagues", () => {
    const IDP: LeagueIdpValuesResponse = {
      ok: true,
      idp: true,
      below_replacement_ids: [],
      unscored_keys: ["bonus_def_int_td_50p"],
      players: [
        {
          player_id: "d1",
          name: "Edge Rusher",
          position: "DE",
          family: "DL",
          team: "DET",
          age: 26,
          injury_status: null,
          value: 2706,
          ppg: 15.5,
          projected_points: 240,
          points_over_replacement: 53,
          confidence: "high",
          idp_rank: 1,
        },
        {
          player_id: "d2",
          name: "Thumper Backer",
          position: "LB",
          family: "LB",
          team: "CLE",
          age: 23,
          injury_status: null,
          value: 2358,
          ppg: 16.7,
          projected_points: 220,
          points_over_replacement: 40,
          confidence: "low",
          idp_rank: 2,
        },
      ],
    };

    it("leaves a non-IDP league exactly as it was: no defense chips", () => {
      render(
        <PlayersContent
          leagueId="league1"
          leagueName="Dynasty Overlords"
          data={DATA}
          idp={{ ok: true, idp: false, players: [] }}
        />,
      );
      expect(within(screen.getByRole("tablist", { name: "Position" })).queryByRole("tab", { name: "DL" })).not.toBeInTheDocument();
      expect(screen.queryByText("Edge Rusher")).not.toBeInTheDocument();
    });

    it("keeps defenders off the offensive board and shows them, valued and caveated, under a DL/LB/DB chip", () => {
      render(<PlayersContent leagueId="league1" leagueName="Dynasty Overlords" data={DATA} idp={IDP} />);
      expect(screen.queryByText("Edge Rusher")).not.toBeInTheDocument();

      pickPosition("DL");

      expect(screen.getByText("Edge Rusher")).toBeInTheDocument();
      expect(screen.queryByText("Thumper Backer")).not.toBeInTheDocument();
      expect(screen.queryByText("Alpha Receiver")).not.toBeInTheDocument();
      expandRow(0);
      expect(screen.getByText("Solid sample")).toBeInTheDocument();
      expect(screen.getByText(/not market prices/)).toBeInTheDocument();
      expect(screen.getByText(/bonus_def_int_td_50p/)).toBeInTheDocument();
      // Compare / Add to Trade are not offered for defenders (those engines do not value them yet).
      expect(screen.queryByRole("link", { name: "Compare" })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Add to Trade" })).not.toBeInTheDocument();
    });
  });
  it("folds the controls into one row: view select + search + Filters (position is the strip below, sort is above the list)", () => {
    const { container } = render(<PlayersContent leagueId="L1" leagueName="Test League" data={DATA} rosters={[{ players: ["p1"] }]} />);
    const row = screen.getByTestId("players-controls");
    expect(within(row).getByRole("button", { name: "Search players" })).toBeInTheDocument(); // collapsed: a 44px icon, never a squeezed field
    expect(within(row).getByRole("button", { name: /^Filters/ })).toBeInTheDocument();
    // The Players / Prospects view is compact tabs; the only select on the page is the sort above the list.
    expect(container.querySelectorAll("select")).toHaveLength(1);
    expect(screen.getByRole("tablist", { name: "Position" })).toBeInTheDocument();
    expect(within(row).getByRole("tab", { name: "Prospects" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Sort players" })).toBeInTheDocument();
    expect(container.innerHTML).not.toContain("max-sm:w-full");
  });
});
