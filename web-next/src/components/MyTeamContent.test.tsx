import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { collapsedModuleProblems } from "@/components/ui/assertCompactInformative";
import { MyTeamContent } from "./MyTeamContent";
import type { LineupPlayer, MyTeamNeedsResponse, MyTeamResponse, TeamRanking } from "@/lib/api";

function player(overrides: Partial<LineupPlayer>): LineupPlayer {
  return {
    player_id: "1",
    name: "Test Player",
    position: "RB",
    team: "SF",
    age: 25,
    status: "Active",
    injury_status: null,
    injury_label: "",
    ruled_out: false,
    tier: "starter",
    score: 2000,
    slot: "RB",
    suggested_starter: true,
    roster_slot: "starter",
    opportunity_label: null,
    overall_rating: 88,
    ...overrides,
  };
}

const MY_TEAM: MyTeamResponse = {
  ok: true,
  reason: "",
  roster_id: "1",
  starters: [
    player({ player_id: "qb1", name: "Test Quarterback", position: "QB", slot: "QB", overall_rating: 95 }),
    player({ player_id: "rb1", name: "Test Running Back", position: "RB", slot: "RB", overall_rating: 88 }),
  ],
  bench: [
    player({
      player_id: "wr1",
      name: "Test Bench Receiver",
      position: "WR",
      slot: "BENCH",
      suggested_starter: false,
      roster_slot: "bench",
      overall_rating: 61,
    }),
    player({
      player_id: "te1",
      name: "Test IR Tight End",
      position: "TE",
      slot: "BENCH",
      suggested_starter: false,
      roster_slot: "ir",
      injury_label: "IR",
      overall_rating: null,
    }),
  ],
};

const NEEDS: MyTeamNeedsResponse = {
  ok: true,
  reason: "",
  show_franchise_construction: true,
  superflex: false,
  te_premium: false,
  strengths: ["RB"],
  weaknesses: ["WR"],
  biggest_need: { label: "Biggest Need", value: "Wide Receiver", note: "Starter and depth coverage identify this as the clearest current roster deficiency." },
  position_groups: [
    { position: "QB", classification: "covered", reasons: ["QB is covered."], upgrade_opportunity: false, temporary_injury_pressure: false },
    { position: "WR", classification: "short_term_need", reasons: ["WR is below the league comparison baseline."], upgrade_opportunity: false, temporary_injury_pressure: false },
  ],
};

const TEAM_RANKING: TeamRanking = {
  roster_id: "1",
  team_name: "Dynasty Overlords",
  owner_name: "Test Owner",
  owner_username: "test_owner",
  avatar_url: null,
  wins: 7,
  losses: 6,
  ties: 0,
  record_label: "7-6",
  points_for: 1180.2,
  points_against: 1140.6,
  standing_rank: 3,
  win_pct_label: "53.8%",
  points_for_label: "1,180.2",
  points_against_label: "1,140.6",
  playoff_status: "Playoff seed #3",
  on_playoff_line: false,
  power_rank: 2,
  power_rank_tied: false,
  power_score: 8400,
  franchise_rank: 1,
  franchise_rank_tied: true,
  franchise_score: 9100,
  draft_capital_rank: 2,
  draft_capital_rank_tied: false,
  draft_capital_score: 420,
  pick_count: 7,
  first_rounders: 1,
  starter_rank: 3,
  starter_rank_tied: false,
  starter_score: 6100,
  bench_rank: 5,
  bench_rank_tied: false,
  bench_score: 2300,
  age_rank: 4,
  age_rank_tied: false,
  average_age: 26.4,
  strategy: "contender",
  strategy_label: "Contender",
  archetype: "win_now_contender",
  archetype_label: "Win-Now Contender",
  archetype_explanation: null,
  archetype_strengths: ["RB"],
  archetype_risks: [],
  archetype_recommendations: [],
  trade_tendency: "Neutral",
  transaction_activity_count: 3,
  firsts_acquired: 0,
  firsts_sent: 1,
  current_streak: 1,
  team_badges: [],
  injured_starters: 0,
  health_flag: "Stable",
};

/** Open a CompactModule by its collapsed header. */
/** Rows are inline accordions: expand each visible row so its tile facts (OVR, bye, value) are on screen. */
function expandRows() {
  for (const btn of Array.from(document.querySelectorAll("[data-testid^=roster-row] button[aria-expanded=false]"))) fireEvent.click(btn);
}

/** Open a Bench / IR / Taxi / IDP / Keepers row of the grouped roster list. */
function open(title: string) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${title}[ ,]`) }));
}

beforeEach(() => window.localStorage.clear());

describe("MyTeamContent need links", () => {
  it("lays the hero, position strength, lineup and bench rail out as direct children of one grid that the 1024+ CSS places", () => {
    render(<MyTeamContent leagueId="L1" leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const grid = screen.getByTestId("myteam-grid");
    for (const id of ["team-hero", "position-strength", "lineup-faces"]) expect(grid).toContainElement(screen.getByTestId(id));
    expect(grid.querySelector(":scope > .roster-rail")).not.toBeNull();
    expect(screen.getByTestId("lineup-faces").querySelector(".lineup-faces-grid")).not.toBeNull();
  });

  it("offers one primary action for the biggest need plus Trade ideas when there is a real need", () => {
    render(<MyTeamContent leagueId="L1" leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.getByRole("link", { name: "Find a WR" })).toHaveAttribute("href", "/waivers/L1?name=Dynasty%20Overlords");
    expect(screen.getByRole("link", { name: "Trade ideas" })).toHaveAttribute("href", "/trade-hub/L1?name=Dynasty%20Overlords");
    expect(screen.getByTestId("biggest-need")).toHaveTextContent("Biggest need: WR");
  });

  it("makes the hero chips and rank bars links to the rank board that explains them, Avg Age included", () => {
    render(<MyTeamContent leagueId="L1" leagueName="My League" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.getByRole("link", { name: /Record.*open your league standing/ })).toHaveAttribute("href", "/league-rankings/L1?name=My%20League#your-standing");
    fireEvent.click(screen.getByRole("button", { name: /^Rank bars/ }));
    expect(screen.getByRole("link", { name: /Bench.*Bench Depth rankings/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Average age.*open the Roster Age rankings/ })).toHaveAttribute("href", "/league-rankings/L1?name=My%20League#board-age");
  });

  it("labels the page with its age when the API served last-known provider data", () => {
    const stale = new Date(Date.now() - 20 * 60_000).toISOString();
    render(<MyTeamContent leagueId="L1" leagueName="My League" myTeam={{ ...MY_TEAM, sleeper_data_as_of: stale }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.getByTestId("freshness-label")).toHaveTextContent(/League data as of 2\dm ago \(may be behind\)/);
  });

  it("shows no links without a league id", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.queryByRole("link", { name: /Find a WR/ })).toBeNull();
    expect(screen.queryByRole("link", { name: "Trade ideas" })).toBeNull();
  });
});

describe("MyTeamContent hero and rank bars", () => {
  it("has a small hero with Record, Draft capital and Long term chips, and no Holes/Injured cards or 6-tile snapshot", () => {
    const ranking = { ...TEAM_RANKING, archetype_explanation: "Built to win now.", archetype_strengths: ["RB depth"], archetype_risks: ["Thin at TE"], archetype_recommendations: ["Add a TE"], trade_tendency: "Buyer", trade_tendency_buy_count: 3, trade_tendency_sell_count: 1 };
    render(<MyTeamContent leagueId="L1" leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={ranking} leagueSize={10} />);
    const hero = screen.getByTestId("team-hero");
    for (const label of [/Record/, /Draft capital/, /Long term/, /Win-Now Contender/, /team value/]) expect(hero).toHaveTextContent(label);
    expect(within(hero).getByTestId("hero-chip-record")).toHaveTextContent("7-6");
    expect(hero).not.toHaveTextContent(/Holes|Injured/);
    expect(screen.queryByTestId("stat-strip-team.snapshot")).toBeNull();
    expect(screen.queryByText("Team Snapshot")).toBeNull();
    // Other ranks live in the Rank bars module, with the archetype read when opened.
    fireEvent.click(screen.getByRole("button", { name: /^Rank bars/ }));
    const bars = screen.getByTestId("rank-bars");
    for (const label of [/This season/, /Starters/, /Bench/]) expect(bars).toHaveTextContent(label);
    expect(within(bars).getByTestId("team-average-age")).toHaveTextContent("Average age 26.4 · age rank #4");
    expect(within(bars).getByText("Built to win now.")).toBeInTheDocument();
    expect(within(bars).getByText("Add a TE")).toBeInTheDocument();
    expect(within(bars).getByText(/Trade behavior: Buyer \(3 acquired · 1 sent\)/)).toBeInTheDocument();
  });

  it("does not show a percentile against a tiny league", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={{ ...TEAM_RANKING, power_rank: 2 }} leagueSize={2} />);
    expect(screen.getByTestId("team-hero")).not.toHaveTextContent("percentile");
  });
});

describe("MyTeamContent", () => {
  it("has one hero, no second tab row, and no collapsed module that is an empty header", () => {
    const { container } = render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.getAllByTestId("team-hero")).toHaveLength(1);
    expect(screen.queryAllByRole("tablist")).toHaveLength(0);
    expect(container.querySelectorAll('button[aria-expanded="false"]').length).toBeGreaterThan(2);
    expect(collapsedModuleProblems(container)).toEqual([]);
  });

  it("renders real starters as a face grid and bench/IR behind their rows", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    expect(screen.getByRole("heading", { name: "My Team" })).toBeInTheDocument();
    const grid = screen.getByTestId("lineup-faces");
    expect(within(grid).getAllByTestId("lineup-face")).toHaveLength(2);
    expect(within(grid).getByRole("button", { name: /Test Quarterback, QB/ })).toBeInTheDocument();
    expect(within(grid).getAllByTestId("player-avatar-slot")).toHaveLength(2);
    // Bench and IR players live behind their own rows.
    expect(screen.queryByText("Test Bench Receiver")).not.toBeInTheDocument();
    open("Bench");
    expect(screen.getByText("Test Bench Receiver")).toBeInTheDocument();
    open("IR");
    expect(screen.getByText("Test IR Tight End")).toBeInTheDocument();
    // Bench / IR rows carry a face stack and a value chip.
    expect(within(screen.getByTestId("roster-group-bench")).getByTestId("face-stack")).toBeInTheDocument();
    expect(within(screen.getByTestId("roster-group-ir")).getByTestId("expand-value")).toHaveTextContent("2,000");
    // Opened rows are accordions: the bench receiver's tile carries its real OVR.
    const wr = screen.getAllByTestId("roster-row-muted").find((r) => r.textContent?.includes("Test Bench Receiver"))!;
    fireEvent.click(wr.querySelector("button[aria-expanded]")!);
    expect(within(wr).getByText("61")).toBeInTheDocument();
  });

  it("flags a locked, hurt starter with an amber ring and 'Left game', and an open slot as 'to fix'", () => {
    const hurt = player({ player_id: "te9", name: "Chris Loveland", position: "TE", slot: "FLEX", injury_label: "Q", ruled_out: true, game_locked: true });
    render(<MyTeamContent leagueId="L1" leagueName="L" myTeam={{ ...MY_TEAM, starters: [...MY_TEAM.starters, hurt], open_slots: ["K"] }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const face = screen.getAllByTestId("lineup-face").find((f) => f.textContent?.includes("Loveland"))!;
    expect(face).toHaveAttribute("data-flag", "Left game");
    expect(face).toHaveTextContent("Left game");
    expect(face).toHaveTextContent("FLEX");
    expect(screen.getByTestId("lineup-health")).toHaveTextContent("1 to fix");
    expect(screen.getByRole("status")).toHaveTextContent("Open slot this week: K");
  });

  // coridian_, 2026-10-18, screenshot: a row with no OVR rating left its
  // value/"VALUE" column shifted out of alignment with rows that do have
  // one. OvrGauge now reserves the same space either way — not a
  // fabricated number, just a same-size invisible placeholder.
  it("never fabricates an OVR for an unrated player (the tile simply has no OVR fact)", async () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    open("IR");
    expandRows();
    // Rows that closed because another opened (one at a time) finish their exit first.
    await waitFor(() => expect(document.querySelector("[data-testid=row-expanded] [data-fact=ovr]")).toBeNull());
  });

  // coridian_, 2026-10-18, screenshot: "the bench should be in order so.
  // QBs, RBs, WRs, TEs, K, DST" — the API returns bench players in value
  // order, mixing positions together.
  it("sorts the active bench by position (QB, RB, WR, TE, K, DST)", () => {
    const mixedOrderTeam: MyTeamResponse = {
      ...MY_TEAM,
      bench: [
        player({ player_id: "bk1", name: "Bench Kicker", position: "K", roster_slot: "bench" }),
        player({ player_id: "bwr1", name: "Bench Receiver", position: "WR", roster_slot: "bench" }),
        player({ player_id: "bqb1", name: "Bench Quarterback", position: "QB", roster_slot: "bench" }),
        player({ player_id: "brb1", name: "Bench Running Back", position: "RB", roster_slot: "bench" }),
      ],
    };
    const { container } = render(
      <MyTeamContent leagueName="Dynasty Overlords" myTeam={mixedOrderTeam} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />,
    );

    open("Bench");
    const text = container.textContent || "";
    const names = ["Bench Quarterback", "Bench Running Back", "Bench Receiver", "Bench Kicker"];
    const indices = names.map((name) => text.indexOf(name));
    expect(indices.every((index) => index !== -1)).toBe(true);
    expect(indices).toEqual([...indices].sort((a, b) => a - b));
  });

  it("renders ONE row of position tiles with amber/green chips (never red) and opens the room sentence on tap", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    const section = screen.getByTestId("position-strength");
    expect(screen.queryByText("Team analysis")).toBeNull();
    expect(within(section).getByTestId("strength-tile-WR")).toHaveTextContent("Thin");
    expect(within(section).getByTestId("strength-tile-QB")).toHaveTextContent("Covered");
    expect(within(section).getByTestId("strength-tile-WR").innerHTML).not.toContain("--color-danger");
    expect(within(section).getAllByTestId("face-stack").length).toBeGreaterThan(0);
    expect(screen.queryByText("WR is below the league comparison baseline.")).not.toBeInTheDocument();
    fireEvent.click(within(section).getByTestId("strength-tile-WR"));
    expect(screen.getByText("WR is below the league comparison baseline.")).toBeInTheDocument();
  });

  it("opens the needs-model numbers under a tile (rank, short depth, aging, future gap) and hides them without a model", () => {
    const withModel: MyTeamNeedsResponse = {
      ...NEEDS,
      needs_model: {
        model_version: "t",
        needed_positions: ["WR"],
        biggest_need: "WR",
        weakest_position: "WR",
        no_need: false,
        headline: "",
        league_size: 12,
        basis: "",
        dynasty: true,
        model_status: { degraded: false, codes: [] } as never,
        positions: [
          {
            position: "WR",
            tier: "primary",
            score: 1,
            starters: 2,
            weakest_slot: { slot: "WR2", rank: 9, of: 12, pct: 0.73, ppg: 9 },
            slot_ranks: [{ slot: "WR1", rank: 3, of: 12, pct: 0.18, ppg: 15 }, { slot: "WR2", rank: 9, of: 12, pct: 0.73, ppg: 9 }],
            upgrade: { ppw: 0, ros: 0, name: "", player_id: "", ppg: null },
            healthy_count: 3,
            required_depth: 4,
            depth_short: 1,
            injured_starters: [],
            aging_starters: ["Old Guy"],
            future_gap: true,
            reasons: [],
          },
        ],
      },
    };
    const { unmount } = render(<MyTeamContent leagueName="L" myTeam={MY_TEAM} needs={withModel} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.queryByTestId("room-needs")).toBeNull();
    fireEvent.click(within(screen.getByTestId("position-strength")).getByTestId("strength-tile-WR"));
    const detail = screen.getByTestId("room-needs");
    expect(detail).toHaveTextContent("WR2 ranks 9th of 12");
    expect(detail).toHaveTextContent("Short 1 deep");
    expect(detail).toHaveTextContent("1 aging starter");
    expect(detail).toHaveTextContent("Future gap");
    expect(screen.getByTestId("room-slot-ranks")).toHaveTextContent("WR1 ranks 3rd of 12 · WR2 ranks 9th of 12");
    unmount();

    render(<MyTeamContent leagueName="L" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    fireEvent.click(within(screen.getByTestId("position-strength")).getByTestId("strength-tile-WR"));
    expect(screen.queryByTestId("room-needs")).toBeNull();
  });

  it("headlines a green 'No glaring needs' when the model found none and no biggest need is named", () => {
    const calm = { ...NEEDS, biggest_need: null, weaknesses: [], needs_model: { no_need: true, weakest_position: null, positions: [] } as never };
    render(<MyTeamContent leagueName="L" myTeam={MY_TEAM} needs={calm} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.getByTestId("needs-headline")).toHaveTextContent("No glaring needs");
    expect(screen.queryByTestId("biggest-need")).toBeNull();
  });

  it("shows the real team value total with the rank ring named by its rank", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    // 4 players x 2000
    expect(screen.getByTestId("team-hero")).toHaveTextContent("8,000 team value");
    const label = within(screen.getByTestId("team-hero")).getByTestId("status-ring").getAttribute("aria-label");
    expect(label).toMatch(/^Team value rank \d+(st|nd|rd|th) of 10 teams$/);
  });

  it("builds the value split from real values and omits Taxi when there is none", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    const split = screen.getByTestId("value-split");
    expect(split).toHaveTextContent("Where your value sits");
    expect(split).toHaveTextContent("Starters 50% · Bench 25% · IR 25%");
    expect(within(split).getByRole("img", { name: "Starters 50% · Bench 25% · IR 25%" })).toBeInTheDocument();
    expect(screen.queryByTestId("roster-group-taxi")).not.toBeInTheDocument();
    expect(screen.queryByText(/placeholder/i)).not.toBeInTheDocument();
  });

  it("degrades gracefully when the best-effort roster-needs fetch fails", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={null} teamRanking={null} leagueSize={0} />);

    expect(screen.getByTestId("lineup-faces")).toHaveTextContent("Quarterback");
    expect(screen.queryByTestId("position-strength")).toBeNull();
  });

  it("shows the roster-not-ready message instead of an empty lineup when `reason` is set", () => {
    const notReady: MyTeamResponse = { ok: true, reason: "empty_roster", starters: [], bench: [] };
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={notReady} needs={null} teamRanking={null} leagueSize={0} />);

    expect(screen.getByText("Your roster in this league looks empty.")).toBeInTheDocument();
  });

  // Recommendation-compliance audit, Check 3 follow-up — My Team's own
  // injury-alert/value-trend GM Plan/Dashboard tiles already carry
  // route_player_id and already get it threaded through as ?playerId= by
  // gamePlanTileHref (same mechanism #1293 gave Waivers/Trade Hub). This
  // page must actually surface/highlight that specific roster row, not just
  // avoid crashing when the param is present.
  describe("highlightPlayerId (GM Plan deep link)", () => {
    it("marks no row as highlighted without a highlightPlayerId (current/before behavior)", () => {
      const { container } = render(
        <MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />,
      );
      expect(container.querySelector('[data-highlighted="true"]')).toBeNull();
    });

    it("highlights the named starter", () => {
      const { container } = render(
        <MyTeamContent
          leagueName="Dynasty Overlords"
          myTeam={MY_TEAM}
          needs={NEEDS}
          teamRanking={TEAM_RANKING}
          leagueSize={10}
          highlightPlayerId="rb1"
        />,
      );
      const highlighted = container.querySelector('[data-highlighted="true"]');
      expect(highlighted).not.toBeNull();
      expect(highlighted?.textContent).toContain("Back");
    });

    it("highlights the named bench player, including one on Injured Reserve", () => {
      const { container } = render(
        <MyTeamContent
          leagueName="Dynasty Overlords"
          myTeam={MY_TEAM}
          needs={NEEDS}
          teamRanking={TEAM_RANKING}
          leagueSize={10}
          highlightPlayerId="te1"
        />,
      );
      const highlighted = container.querySelector('[data-highlighted="true"]');
      expect(highlighted).not.toBeNull();
      expect(highlighted?.textContent).toContain("Test IR Tight End");
    });

    it("falls back gracefully (no crash, no highlight) when the playerId matches nothing on the roster", () => {
      const { container } = render(
        <MyTeamContent
          leagueName="Dynasty Overlords"
          myTeam={MY_TEAM}
          needs={NEEDS}
          teamRanking={TEAM_RANKING}
          leagueSize={10}
          highlightPlayerId="does-not-exist"
        />,
      );
      expect(container.querySelector('[data-highlighted="true"]')).toBeNull();
      expect(screen.getByTestId("lineup-faces")).toHaveTextContent("Quarterback");
    });
  });

  // Logic audit 2026-10-21: in-season lineups never start a player on bye;
  // the server benches him with start_ineligible_reason "Bye" and lists any
  // slot nobody eligible could fill.
  it("tags a bye-week bench player and names open lineup slots", () => {
    const weekly: MyTeamResponse = {
      ...MY_TEAM,
      week: 7,
      lineup_basis: "weekly_projection",
      lineup_basis_label: "This week's lineup: ranked by projected points.",
      open_slots: ["TE"],
      bench: [
        player({
          player_id: "rb9",
          name: "Test Bye Back",
          slot: "BENCH",
          suggested_starter: false,
          roster_slot: "bench",
          on_bye: true,
          start_ineligible_reason: "Bye",
        }),
      ],
    };
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={weekly} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    open("Bench");
    expandRows();
    expect(screen.getAllByText(/BYE/).length).toBeGreaterThan(0);
    expect(screen.getByRole("status")).toHaveTextContent("Open slot this week: TE");
    expect(screen.getByText(/This week's lineup: ranked by projected points/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Week 7 lineup" })).toBeInTheDocument();
  });

  it("shows no weekly notes for an older API response without the weekly fields", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    expect(screen.queryByText("· BYE")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("MyTeamContent best ball", () => {
  it("replaces the suggested Starters/Bench split with one roster list and the best ball note", () => {
    render(
      <MyTeamContent
        leagueName="Best Ball League"
        myTeam={{
          ...MY_TEAM,
          best_ball: true,
          lineup_advice_message: "Best ball league: Sleeper sets your lineup automatically.",
        }}
        needs={NEEDS}
        teamRanking={TEAM_RANKING}
        leagueSize={10}
      />,
    );
    expect(screen.getByText("Best ball league: Sleeper sets your lineup automatically.")).toBeInTheDocument();
    expect(screen.queryByTestId("lineup-faces")).not.toBeInTheDocument();
    open("Roster");
    // Suggested starters and active bench share the one roster list.
    expect(screen.getByText("Test Quarterback")).toBeInTheDocument();
    expect(screen.getByText("Test Bench Receiver")).toBeInTheDocument();
    open("IR");
    expect(screen.getByText("Test IR Tight End")).toBeInTheDocument();
  });

  it("adds an IDP tab with model values only in IDP leagues", () => {
    const idp = [
      player({ player_id: "dl1", name: "Test Edge", position: "DL", score: 900, tier: null, overall_rating: null, slot: null }),
      player({ player_id: "lb1", name: "Test Backer", position: "LB", score: null, tier: null, overall_rating: null, slot: null }),
    ];
    render(
      <MyTeamContent leagueName="IDP League" myTeam={{ ...MY_TEAM, idp_players: idp }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={12} />,
    );
    open("IDP");
    expect(screen.getByText("Test Edge")).toBeInTheDocument();
    expect(screen.getByText("Test Backer")).toBeInTheDocument();
    expect(screen.getAllByText("900").length).toBeGreaterThan(0);
  });

  it("renders a D/ST starter with identity only: no Quick View button", () => {
    const dst = player({ player_id: "SF", name: "49ers D/ST", position: "DEF", team: "SF", slot: "DEF", tier: null, score: null, overall_rating: null, age: null });
    render(
      <MyTeamContent leagueName="L" myTeam={{ ...MY_TEAM, bench: [...MY_TEAM.bench, { ...dst, slot: "BENCH", roster_slot: "bench", suggested_starter: false }] }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={12} />,
    );
    open("Bench");
    expect(screen.getByText("49ers D/ST")).toBeInTheDocument();
    const rows = screen.getAllByTestId("roster-row-muted");
    const dstRow = rows.find((r) => r.textContent?.includes("49ers D/ST"))!;
    fireEvent.click(dstRow.querySelector("button[aria-expanded]")!);
    expect(within(dstRow).queryByRole("button", { name: "Open profile" })).not.toBeInTheDocument();
    const wrRow = rows.find((r) => r.textContent?.includes("Test Bench Receiver"))!;
    fireEvent.click(wrRow.querySelector("button[aria-expanded]")!);
    expect(within(wrRow).getByRole("button", { name: "Open profile" })).toBeInTheDocument();
  });

  it("shows no IDP row in a non-IDP league", () => {
    render(<MyTeamContent leagueName="Std" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={12} />);
    expect(screen.queryByTestId("roster-group-idp")).not.toBeInTheDocument();
  });
});
