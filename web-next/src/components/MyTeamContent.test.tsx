import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/useAppRouter", () => ({ useRouter: () => ({ push: vi.fn() }) }));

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

/** The Needs section (position strength, rank bars, value split) is on the page under the roster: there is no tab to switch to. */
function needsTab() {
  expect(screen.queryByRole("tab", { name: "Needs" })).toBeNull();
  expect(screen.getByTestId("needs-tab")).toBeInTheDocument();
}

beforeEach(() => window.localStorage.clear());

describe("MyTeamContent need links", () => {
  it("lays the hero and the Roster view out as direct children of one grid that the 1024+ CSS places", () => {
    render(<MyTeamContent leagueId="L1" leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const grid = screen.getByTestId("myteam-grid");
    for (const id of ["team-hero", "roster-tab"]) expect(grid).toContainElement(screen.getByTestId(id));
    expect(grid.querySelector(":scope > [data-testid=roster-tab]")).not.toBeNull();
    needsTab();
    expect(grid.querySelector(":scope > [data-testid=needs-tab]")).not.toBeNull();
  });

  it("puts the one need action in the hero (waivers) and keeps trade ideas on the Needs view, showing the need once", () => {
    render(<MyTeamContent leagueId="L1" leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(within(screen.getByTestId("team-hero")).getByRole("link", { name: "Find WR help" })).toHaveAttribute("href", "/waivers/L1?name=Dynasty%20Overlords");
    expect(within(screen.getByTestId("hero-need")).getByText("Biggest need: WR")).toBeInTheDocument();
    needsTab();
    expect(screen.getByRole("link", { name: "See trade ideas for WR" })).toHaveAttribute("href", "/trade-hub/L1?name=Dynasty%20Overlords");
    expect(screen.queryByTestId("biggest-need")).toBeNull();
    expect(screen.queryByRole("link", { name: "Find a WR" })).toBeNull();
  });

  it("makes the rank bars links to the rank board that explains them, Avg Age included", () => {
    render(<MyTeamContent leagueId="L1" leagueName="My League" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    needsTab();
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
    expect(screen.queryByRole("link", { name: /See trade ideas/ })).toBeNull();
    needsTab();
    expect(screen.queryByRole("link", { name: /Find a WR/ })).toBeNull();
  });
});

describe("MyTeamContent hero and rank bars", () => {
  it("has one hero with Record, Rank and Avg age tiles, the outlook tag and the biggest need", () => {
    const ranking = { ...TEAM_RANKING, archetype_explanation: "Built to win now.", archetype_strengths: ["RB depth"], archetype_risks: ["Thin at TE"], archetype_recommendations: ["Add a TE"], trade_tendency: "Buyer", trade_tendency_buy_count: 3, trade_tendency_sell_count: 1 };
    render(<MyTeamContent leagueId="L1" leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={ranking} leagueSize={10} />);
    const hero = screen.getByTestId("team-hero");
    for (const text of ["Your team", "Dynasty Overlords", "Win-Now Contender", "7-6", "Record", "2nd", "of 10 teams", "26.4", "Avg age"]) expect(hero).toHaveTextContent(text);
    // The old "WR thin, QB covered" chip line is gone from the hero.
    expect(screen.queryByTestId("hero-chips")).toBeNull();
    expect(hero).not.toHaveTextContent(/Holes|Injured/);
    // Other ranks live in the Rank bars module on the Needs view, with the archetype read when opened.
    needsTab();
    fireEvent.click(screen.getByRole("button", { name: /^Rank bars/ }));
    const bars = screen.getByTestId("rank-bars");
    for (const label of [/This season/, /Starters/, /Bench/]) expect(bars).toHaveTextContent(label);
    expect(within(bars).getByTestId("team-average-age")).toHaveTextContent("Average age 26.4 · age rank #4");
    expect(within(bars).getByText("Built to win now.")).toBeInTheDocument();
    expect(within(bars).getByText("Add a TE")).toBeInTheDocument();
    expect(within(bars).getByText(/Trade behavior: Buyer \(3 acquired · 1 sent\)/)).toBeInTheDocument();
  });

  it("derives the average age from the roster when the ranking has none, and leaves the tile out with no ages at all", () => {
    const { unmount } = render(<MyTeamContent leagueName="L" myTeam={MY_TEAM} needs={NEEDS} teamRanking={{ ...TEAM_RANKING, average_age: null }} leagueSize={10} />);
    expect(screen.getByTestId("team-hero")).toHaveTextContent("25.0");
    unmount();
    const noAges = { ...MY_TEAM, starters: MY_TEAM.starters.map((p) => ({ ...p, age: null })), bench: MY_TEAM.bench.map((p) => ({ ...p, age: null })) };
    render(<MyTeamContent leagueName="L" myTeam={noAges} needs={NEEDS} teamRanking={{ ...TEAM_RANKING, average_age: null }} leagueSize={10} />);
    expect(screen.getByTestId("team-hero")).not.toHaveTextContent("Avg age");
  });

  it("does not show a percentile against a tiny league", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={{ ...TEAM_RANKING, power_rank: 2 }} leagueSize={2} />);
    expect(screen.getByTestId("team-hero")).not.toHaveTextContent("percentile");
  });
});

describe("MyTeamContent", () => {
  it("has one hero, no second tab row (Needs is a section under the roster), and no collapsed module that is an empty header", () => {
    const { container } = render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.getAllByTestId("team-hero")).toHaveLength(1);
    expect(screen.queryAllByRole("tablist")).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "Needs" })).toBeInTheDocument();
    expect(collapsedModuleProblems(container)).toEqual([]);
    needsTab();
    expect(container.querySelectorAll('button[aria-expanded="false"]').length).toBeGreaterThan(2);
    expect(collapsedModuleProblems(container)).toEqual([]);
  });

  it("an old link to the Needs view scrolls to the Needs section", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} scrollToNeeds />);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(document.getElementById("needs"));
  });

  it("a failed needs read keeps the roster and says so", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={null} teamRanking={null} leagueSize={10} onRetrySupplements={() => {}} />);
    expect(screen.getByTestId("myteam-supplements-failed")).toBeInTheDocument();
    expect(screen.getByTestId("roster-tab")).toBeInTheDocument();
  });

  it("renders real starters and bench as photo rows with short names and a plain overall number", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    expect(screen.getByRole("heading", { name: "My team" })).toBeInTheDocument();
    const starters = screen.getByTestId("roster-group-starters");
    expect(within(starters).getAllByTestId("photo-row")).toHaveLength(2);
    const qb = within(starters).getAllByTestId("photo-row")[0];
    expect(qb).toHaveTextContent("T. Quarterback");
    expect(qb).toHaveTextContent("QB · SF");
    expect(qb).toHaveTextContent("95");
    expect(qb).toHaveTextContent("Overall");
    // Bench and IR are their own sections, always listed.
    const bench = screen.getByTestId("roster-group-bench");
    expect(screen.queryByTestId("roster-group-bench-expand")).toBeNull();
    expect(within(bench).getByText("T. Bench Receiver")).toBeInTheDocument();
    expect(within(bench).getByText("61")).toBeInTheDocument();
    const ir = screen.getByTestId("roster-group-ir");
    expect(within(ir).getByText("T. IR Tight End")).toBeInTheDocument();
    // An injured player shows the real status in the red injury chip and no overall number.
    expect(within(ir).getByTestId("roster-injury-chip")).toHaveTextContent("IR");
    expect(within(ir).getByTestId("roster-injury-chip")).toHaveAttribute("data-tone", "danger");
    expect(ir).not.toHaveTextContent("Check status");
    expect(ir).not.toHaveTextContent("Overall");
  });

  it("shows the top three starters and expands the rest in place from the See all row", () => {
    const many = Array.from({ length: 8 }, (_, i) => player({ player_id: `s${i}`, name: `Starter Number${i}`, position: "WR", slot: "WR" }));
    render(<MyTeamContent leagueName="L" myTeam={{ ...MY_TEAM, starters: many }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const section = screen.getByTestId("roster-group-starters");
    expect(within(section).getAllByTestId("photo-row")).toHaveLength(3);
    expect(section).toHaveTextContent("top 3 of 8");
    const expand = within(section).getByRole("button", { name: /See all 8 starters/ });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(expand);
    expect(within(section).getAllByTestId("photo-row")).toHaveLength(8);
    expect(within(section).getByRole("button", { name: /Show fewer/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("shows the top three bench players with a See all row counted from the real bench", () => {
    const bench = Array.from({ length: 6 }, (_, i) => player({ player_id: `b${i}`, name: `Bench Number${i}`, position: "WR", slot: "BENCH", roster_slot: "bench", suggested_starter: false }));
    render(<MyTeamContent leagueName="L" myTeam={{ ...MY_TEAM, bench }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const section = screen.getByTestId("roster-group-bench");
    expect(within(section).getAllByTestId("photo-row")).toHaveLength(3);
    fireEvent.click(within(section).getByRole("button", { name: /See all 6 bench players/ }));
    expect(within(section).getAllByTestId("photo-row")).toHaveLength(6);
  });

  it("draws Room strength from the depth of each room and hides a room with no ratings", () => {
    render(<MyTeamContent leagueName="L" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const card = screen.getByTestId("room-strength");
    expect(within(card).getByTestId("room-bar-QB")).toHaveTextContent("95");
    expect(within(card).getByTestId("room-bar-RB")).toHaveTextContent("88");
    expect(within(card).queryByTestId("room-bar-TE")).toBeNull();
    expect(within(card).queryByTestId("room-median-QB")).toBeNull();
  });

  it("flags a locked, ruled-out starter with the red Out chip, and names an open slot", () => {
    const hurt = player({ player_id: "te9", name: "Chris Loveland", position: "TE", slot: "FLEX", injury_label: "Q", ruled_out: true, game_locked: true });
    render(<MyTeamContent leagueId="L1" leagueName="L" myTeam={{ ...MY_TEAM, starters: [...MY_TEAM.starters, hurt], open_slots: ["K"] }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const row = within(screen.getByTestId("roster-group-starters")).getAllByTestId("photo-row").find((f) => f.textContent?.includes("Loveland"))!;
    expect(row).toHaveTextContent("C. Loveland");
    expect(row).toHaveTextContent("TE · SF · Questionable");
    expect(within(row).getByTestId("roster-injury-chip")).toHaveTextContent("Out");
    expect(row).not.toHaveTextContent("Check status");
    expect(screen.getByRole("status")).toHaveTextContent("Open slot this week: K");
  });

  // coridian_, 2026-10-18, screenshot: a row with no OVR rating left its value column out of alignment.
  // Not a fabricated number: a row without a rating simply has no number.
  it("never fabricates an OVR for an unrated player", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={{ ...MY_TEAM, bench: [player({ player_id: "nb", name: "No Rating", position: "WR", overall_rating: null, roster_slot: "bench", slot: "BENCH", suggested_starter: false })] }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const row = within(screen.getByTestId("roster-group-bench")).getByTestId("photo-row");
    expect(row).toHaveTextContent("N. Rating");
    expect(row).not.toHaveTextContent("Overall");
  });

  // coridian_, 2026-10-18, screenshot: "the bench should be in order so. QBs, RBs, WRs, TEs, K, DST".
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
    // Only the top three bench rows show; the See all row opens the rest.
    fireEvent.click(within(screen.getByTestId("roster-group-bench")).getByRole("button", { name: /See all 4 bench players/ }));

    const text = container.textContent || "";
    const names = ["B. Quarterback", "B. Running Back", "B. Receiver", "B. Kicker"];
    const indices = names.map((name) => text.indexOf(name));
    expect(indices.every((index) => index !== -1)).toBe(true);
    expect(indices).toEqual([...indices].sort((a, b) => a - b));
  });

  it("renders ONE row of position tiles with amber/green chips (never red) and opens the room sentence on tap", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    needsTab();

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
    needsTab();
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
    needsTab();
    fireEvent.click(within(screen.getByTestId("position-strength")).getByTestId("strength-tile-WR"));
    expect(screen.queryByTestId("room-needs")).toBeNull();
  });

  it("headlines a green 'No glaring needs' when the model found none and no biggest need is named", () => {
    const calm = { ...NEEDS, biggest_need: null, weaknesses: [], needs_model: { no_need: true, weakest_position: null, positions: [] } as never };
    render(<MyTeamContent leagueName="L" myTeam={MY_TEAM} needs={calm} teamRanking={TEAM_RANKING} leagueSize={10} />);
    needsTab();
    expect(screen.getByTestId("needs-headline")).toHaveTextContent("No glaring needs");
    expect(screen.queryByTestId("biggest-need")).toBeNull();
  });

  it("shows the real team value total on the Needs view", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    needsTab();
    // 4 players x 2000
    expect(screen.getByTestId("team-value-line")).toHaveTextContent("Team value 8,000 · Starters 4,000");
  });

  it("builds the value split from real values and omits Taxi when there is none", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    needsTab();

    const split = screen.getByTestId("value-split");
    expect(split).toHaveTextContent("Where your value sits");
    // The plain line became a legend (color square, label, bold percent); the bar keeps the full line as its accessible label.
    expect(split).toHaveTextContent("Starters50%Bench25%IR25%");
    expect(within(split).getByRole("img", { name: "Starters 50% · Bench 25% · IR 25%" })).toBeInTheDocument();
    expect(screen.queryByTestId("roster-group-taxi")).not.toBeInTheDocument();
    expect(screen.queryByText(/placeholder/i)).not.toBeInTheDocument();
  });

  it("degrades gracefully when the best-effort roster-needs fetch fails", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={null} teamRanking={null} leagueSize={0} />);

    expect(screen.getByTestId("roster-group-starters")).toHaveTextContent("T. Quarterback");
    expect(screen.queryByTestId("hero-chips")).toBeNull();
    needsTab();
    expect(screen.queryByTestId("position-strength")).toBeNull();
  });

  it("shows the roster-not-ready message instead of an empty lineup when `reason` is set", () => {
    const notReady: MyTeamResponse = { ok: true, reason: "empty_roster", starters: [], bench: [] };
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={notReady} needs={null} teamRanking={null} leagueSize={0} />);

    expect(screen.getByText("Your roster in this league looks empty.")).toBeInTheDocument();
  });

  it("says once how many rostered players are not shown, and nothing when none", () => {
    const { rerender } = render(
      <MyTeamContent leagueName="Dynasty Overlords" myTeam={{ ...MY_TEAM, not_shown_count: 2 }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />,
    );
    expect(screen.getByTestId("not-shown-line")).toHaveTextContent("2 players on your Sleeper roster aren't shown: retired or no current NFL record.");
    rerender(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.queryByTestId("not-shown-line")).toBeNull();
  });

  it("says a league Sleeper deleted is gone and offers to remove it, not 'link your account'", () => {
    const gone: MyTeamResponse = { ok: true, reason: "league_deleted", starters: [], bench: [] };
    render(<MyTeamContent leagueId="L1" leagueName="Dynasty Overlords" myTeam={gone} needs={null} teamRanking={null} leagueSize={0} />);

    expect(screen.getByText("Sleeper says this league no longer exists.")).toBeInTheDocument();
    expect(screen.queryByText(/Link your Sleeper account/)).toBeNull();
    expect(screen.getByRole("button", { name: "Remove this league" })).toBeInTheDocument();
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
      expect(highlighted?.textContent).toContain("T. IR Tight End");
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
      expect(screen.getByTestId("roster-group-starters")).toHaveTextContent("T. Quarterback");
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

    expect(within(screen.getByTestId("roster-group-bench")).getByTestId("photo-row")).toHaveTextContent("T. Bye Back");
    expect(within(screen.getByTestId("roster-group-bench")).getByTestId("photo-row")).toHaveTextContent("RB · SF · Bye week");
    expect(screen.getByRole("status")).toHaveTextContent("Open slot this week: TE");
    expect(screen.getByText(/This week's lineup: ranked by projected points/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Starters" })).toBeInTheDocument();
  });

  it("shows no weekly notes for an older API response without the weekly fields", () => {
    render(<MyTeamContent leagueName="Dynasty Overlords" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);

    expect(screen.queryByText("· BYE")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("MyTeamContent Fix lineup", () => {
  it("is one full-width primary button under the starters list, only when a starter is flagged", () => {
    const flagged = { ...MY_TEAM, starters: [player({ player_id: "9", name: "Hurt Starter", ruled_out: true, injury_label: "Out" }), ...MY_TEAM.starters] };
    const { rerender } = render(<MyTeamContent leagueId="L1" leagueName="Lg" myTeam={flagged} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    const section = screen.getByTestId("roster-group-starters");
    const link = within(section).getByRole("link", { name: "Fix lineup" });
    expect(link.className).toContain("w-full");
    const list = section.querySelector(".glass-surface") as HTMLElement;
    expect(list.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(list).not.toContainElement(link);
    rerender(<MyTeamContent leagueId="L1" leagueName="Lg" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={10} />);
    expect(screen.queryByRole("link", { name: "Fix lineup" })).not.toBeInTheDocument();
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
    expect(screen.queryByRole("heading", { name: "Starters" })).not.toBeInTheDocument();
    // Suggested starters and active bench share the one roster list; IR stays its own section.
    const roster = screen.getByTestId("roster-group-starters");
    expect(roster).toHaveTextContent("T. Quarterback");
    expect(roster).toHaveTextContent("T. Bench Receiver");
    expect(within(roster).getByRole("heading", { name: "Roster" })).toBeInTheDocument();
    expect(screen.getByTestId("roster-group-ir")).toHaveTextContent("T. IR Tight End");
  });

  it("adds an IDP tab with model values only in IDP leagues", () => {
    const idp = [
      player({ player_id: "dl1", name: "Test Edge", position: "DL", score: 900, tier: null, overall_rating: null, slot: null }),
      player({ player_id: "lb1", name: "Test Backer", position: "LB", score: null, tier: null, overall_rating: null, slot: null }),
    ];
    render(
      <MyTeamContent leagueName="IDP League" myTeam={{ ...MY_TEAM, idp_players: idp }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={12} />,
    );
    const section = screen.getByTestId("roster-group-idp");
    expect(within(section).getByText("T. Edge")).toBeInTheDocument();
    expect(within(section).getByText("T. Backer")).toBeInTheDocument();
    // The model value stands in where there is no overall rating; an unvalued player shows no number.
    expect(within(section).getByText("900")).toBeInTheDocument();
    expect(within(section).getAllByText("value")).toHaveLength(1);
  });

  it("renders a D/ST starter with identity only: no Quick View button", () => {
    const dst = player({ player_id: "SF", name: "49ers D/ST", position: "DEF", team: "SF", slot: "DEF", tier: null, score: null, overall_rating: null, age: null });
    render(
      <MyTeamContent leagueName="L" myTeam={{ ...MY_TEAM, bench: [...MY_TEAM.bench, { ...dst, slot: "BENCH", roster_slot: "bench", suggested_starter: false }] }} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={12} />,
    );
    const bench = screen.getByTestId("roster-group-bench");
    expect(within(bench).getByText("49ers D/ST")).toBeInTheDocument();
    const rows = within(bench).getAllByTestId("photo-row");
    const dstRow = rows.find((r) => r.textContent?.includes("49ers D/ST"))!;
    expect(dstRow.tagName).toBe("DIV");
    const wrRow = rows.find((r) => r.textContent?.includes("T. Bench Receiver"))!;
    expect(wrRow.tagName).toBe("BUTTON");
  });

  it("shows no IDP row in a non-IDP league", () => {
    render(<MyTeamContent leagueName="Std" myTeam={MY_TEAM} needs={NEEDS} teamRanking={TEAM_RANKING} leagueSize={12} />);
    expect(screen.queryByTestId("roster-group-idp")).not.toBeInTheDocument();
  });
});

describe("MyTeamContent when the league could not be read", () => {
  it("says so with Try again for a failed read, never an empty roster", () => {
    const calls: string[] = [];
    const unread: MyTeamResponse = { ok: true, reason: "league_not_found", starters: [], bench: [] };
    render(<MyTeamContent leagueId="yahoo:461.l.12345:2026" leagueName="Y" myTeam={unread} needs={null} teamRanking={null} leagueSize={10} onRetry={() => calls.push("retry")} />);
    expect(screen.getByText("We couldn't read this Yahoo league just now")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(calls).toEqual(["retry"]);
  });

  it("words a lost team in the platform's terms, not as a Sleeper link", () => {
    const lost: MyTeamResponse = { ok: true, reason: "not_a_member_of_league", starters: [], bench: [] };
    render(<MyTeamContent leagueId="mfl:10015:2025" leagueName="M" myTeam={lost} needs={null} teamRanking={null} leagueSize={10} />);
    expect(screen.getByText(/this MFL league/)).toBeInTheDocument();
    expect(screen.queryByText(/Sleeper/)).toBeNull();
  });
});
