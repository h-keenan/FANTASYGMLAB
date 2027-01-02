import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DashboardContent } from "./DashboardContent";
import { collapsedModuleProblems } from "@/components/ui/assertCompactInformative";
import { api, type DashboardResponse } from "@/lib/api";

// The full-feed panel behind the News row has its own test (DashboardAlerts.test.tsx); the News row reads the feed.
vi.mock("@/lib/useAppRouter", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/DashboardAlerts", () => ({ DashboardAlerts: () => <div data-testid="dashboard-alerts" />, ALERTS_SECTION_HASH: "alerts" }));

const FIXTURE: DashboardResponse = {
  ok: true,
  quiet: false,
  quiet_reason: "",
  reason: "",
  items: [
    {
      category: "top_priority",
      headline: "Trade for a top-12 RB before the deadline",
      reason: "Your roster is bottom-third at RB with no clear bench answer.",
      supporting_context: null,
      destination: "trade_hub",
      route_player_id: "4046",
      route_player_name: "Test Back",
      route_player_position: "RB",
      route_player_team: "SF",
      route_player_tier: "starter",
      route_player_score: 88.4,
      route_player_injury_status: "",
      mentioned_players: [],
      recommendation_narrative: null,
      presentation: null,
      recommendation_id: "rec-1",
      tier_label: "Top Priority",
    },
  ],
  team_snapshot: {
    wins: 7,
    losses: 6,
    ties: 0,
    health_flag: "Stable",
    key_injuries_summary: "",
    top_injury_impact_summary: "",
    top_injury_impact_players: [],
    injured_starters: 0,
    average_age: 26.4,
    power_rank: 2,
    power_rank_tied: false,
    franchise_rank: 1,
    franchise_rank_tied: true,
    starter_rank: 3,
    starter_rank_tied: false,
    bench_rank: 5,
    bench_rank_tied: false,
  },
  entitlement: { is_premium: false, visible_count: 1, hidden_count: 2 },
};

const TRADE_PRESENTATION = {
  trade_package: {
    send: [{ asset_type: "player", player_id: "1", name: "R. Walsh", position: "RB", team: "SF", tier: "starter" }],
    receive: [{ asset_type: "player", player_id: "2", name: "C. Murray", position: "QB", team: "NE", tier: "starter" }],
    value_edge: "Slight edge",
    confidence: "Medium",
  },
  partner_team_name: "Team Iron",
  trade_gain: 450,
};

/** Open a CompactModule by its collapsed header (the accessible name starts with the title). */
function expandModule(title: RegExp | string) {
  fireEvent.click(screen.getByRole("button", { name: typeof title === "string" ? new RegExp(`^${title}`) : title }));
}

describe("DashboardContent", () => {
  it("offers Remove under the deleted-league sentence", () => {
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, reason: "league_deleted" }} />);
    expect(screen.getByText("Sleeper says this league no longer exists.", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove this league" })).toBeInTheDocument();
  });

  beforeEach(() => {
    window.localStorage.clear();
    window.location.hash = "";
    vi.spyOn(api, "getLeagueAlerts").mockResolvedValue({ ok: true, reason: "", items: [] });
  });

  // The bento display order (lib/todayBento.ts BENTO_SLOTS); the model order stays Lineup, Waiver, Trades, News, Next week, Playoffs.
  const ROW_KEYS = ["lineup", "waivers", "trades", "playoffs", "nextWeek", "news"];
  const rowKeys = () => within(screen.getByTestId("overview-rows")).getAllByTestId(/^overview-(lineup|waivers|trades|news|nextWeek|playoffs)$/).map((el) => el.getAttribute("data-testid")!.replace("overview-", ""));
  const matchupMock = (moves: unknown[] = []) =>
    vi.spyOn(api, "getLeagueMatchup").mockResolvedValue({
      ok: true,
      week: 10,
      reason: "",
      my_team: { roster_id: "1", team_name: "Gridiron Gurus", avatar_url: null, starters: [], real_starters: [], open_slots: [], real_empty_slots: [], has_live_data: false },
      opponent: { team_name: "Shiesty", owner_name: null, avatar_url: null, starters: [], real_starters: [], open_slots: [], real_empty_slots: [], has_live_data: false },
      win_probability: { available: true, probability: 0.03, my_projected_total: 109.7, opponent_projected_total: 136.9 },
      suggested_moves: moves,
    } as unknown as Awaited<ReturnType<typeof api.getLeagueMatchup>>);
  const player = (id: string, name: string, pos: string, injury = "") => ({ player_id: id, name, position: pos, team: "NE", tier: "starter", slot: pos, points: 10, projection_status: null, injury_label: injury });

  it("renders the league name and the six-row This week overview from real fixture data", async () => {
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);

    expect(screen.getByRole("heading", { name: "Dynasty Overlords" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "This week" })).toBeInTheDocument();
    // The old "Do this now" list, the slim standing line and the standalone Alerts section are gone.
    expect(screen.queryByTestId("decision-queue")).not.toBeInTheDocument();
    expect(screen.queryByTestId("today-tiles")).not.toBeInTheDocument();
    expect(await screen.findByTestId("overview-playoffs")).toHaveTextContent("7-6");
    expect(rowKeys()).toEqual(ROW_KEYS);
    // The briefing item no row covers is overflow behind See all -> GM Plan, never lost.
    const seeAll = screen.getByTestId("overview-see-all");
    expect(seeAll).toHaveTextContent("1 more in GM Plan");
    expect(seeAll).toHaveAttribute("href", "/gm-plan/abc?name=Dynasty%20Overlords");
    expect(screen.getByTestId("overview-overflow-lead")).toHaveTextContent("Trade for a top-12 RB before the deadline");
    expect(screen.queryByText("Starter Strength")).not.toBeInTheDocument();
    expect(screen.queryByText("Plan ahead")).not.toBeInTheDocument();
    expect(screen.getByText(/2 more moves? on Pro/)).toBeInTheDocument();
  });

  it("labels the page with its age when the API served last-known provider data", () => {
    const stale = new Date(Date.now() - 20 * 60_000).toISOString();
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, sleeper_data_as_of: stale }} />);
    expect(screen.getByTestId("freshness-label")).toHaveTextContent(/League data as of 2\dm ago \(may be behind\)/);
  });

  it("shows no age label for live data", () => {
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);
    expect(screen.queryByText(/League data as of/)).toBeNull();
  });

  it("a quiet week still shows the same six rows, all handled, with no red and nothing invented", async () => {
    matchupMock([]);
    vi.spyOn(api, "getLeagueWaivers").mockResolvedValue({ priority_adds: [], faab_enabled: true, waiver_board: null } as unknown as Awaited<ReturnType<typeof api.getLeagueWaivers>>);
    vi.spyOn(api, "getMyTeamNeeds").mockRejectedValue(new Error("x"));
    vi.spyOn(api, "getTeamRankings").mockRejectedValue(new Error("x"));
    const data: DashboardResponse = { ...FIXTURE, items: [], entitlement: { is_premium: true, visible_count: 0, hidden_count: 0 }, this_week: { mode: "in_season", week: 10, rows: [], next_action: null } };
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={data} />);
    expect(await screen.findByTestId("overview-lineup")).toHaveTextContent("All starters active");
    expect(rowKeys()).toEqual(ROW_KEYS);
    await waitFor(() => expect(screen.getByTestId("overview-waivers")).toHaveTextContent("No adds worth it"));
    expect(screen.getByTestId("overview-trades")).toHaveTextContent("Nothing worth sending");
    expect(await screen.findByText("No news on your players")).toBeInTheDocument();
    expect(screen.getByTestId("overview-nextWeek")).toHaveTextContent("0 byes in Wk");
    expect(screen.getByTestId("overview-see-all")).toHaveTextContent("Full GM Plan");
    const marks = screen.getAllByTestId("overview-state");
    expect(marks.map((m) => m.getAttribute("data-state"))).toEqual(["ok", "ok", "ok", "muted", "ok", "ok"]);
    expect(within(screen.getByTestId("today-overview")).queryByTestId("overview-rows")!.innerHTML).not.toContain("--color-danger");
    // Nothing to act on: no tile carries a button.
    expect(screen.queryAllByTestId("overview-primary")).toEqual([]);
    expect(screen.queryByText(/Nothing needs you/)).not.toBeInTheDocument();
  });

  it("puts the best trade in the Trades row (receive avatar, one line, value gain, deadline, View) that opens Trade Hub", async () => {
    const data: DashboardResponse = {
      ...FIXTURE,
      trade_window: { trade_deadline_week: 11, current_week: 9, trade_deadline_passed: false, message: "" },
      items: [{ ...FIXTURE.items[0], presentation: TRADE_PRESENTATION } as unknown as DashboardResponse["items"][number]],
    };
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={data} />);
    const row = await screen.findByTestId("overview-trades");
    expect(row).toHaveTextContent("with Team Iron");
    expect(row).toHaveTextContent("+450 value");
    expect(row).toHaveTextContent("Deadline Wk 11");
    const button = within(row).getByTestId("overview-primary");
    expect(button).toHaveTextContent("View");
    expect(button).toHaveAttribute("href", expect.stringContaining("/trade-hub/abc"));
    // Its tap shows what you send and get.
    fireEvent.click(within(row).getByTestId("overview-trades-toggle"));
    const lines = within(screen.getByTestId("overview-trades-panel")).getAllByTestId("overview-detail").map((d) => d.textContent);
    expect(lines).toEqual(expect.arrayContaining([expect.stringContaining("Send R. Walsh"), expect.stringContaining("Get C. Murray")]));
    expect(screen.queryByTestId("today-trade-idea")).not.toBeInTheDocument();
  });

  it("never headlines a trade that costs value: a negative idea reads Nothing worth sending, the best positive one leads", async () => {
    const neg = { ...TRADE_PRESENTATION, trade_gain: -125 };
    const mk = (presentation: typeof TRADE_PRESENTATION, id: string) => ({ ...FIXTURE.items[0], presentation, recommendation_id: id }) as unknown as DashboardResponse["items"][number];
    const only = render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, items: [mk(neg, "n")] }} />);
    expect(await screen.findByTestId("overview-trades")).toHaveTextContent("Nothing worth sending");
    expect(only.container.textContent).not.toMatch(/-125/);
    only.unmount();
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, items: [mk(neg, "n"), mk(TRADE_PRESENTATION, "p")] }} />);
    expect(await screen.findByTestId("overview-trades")).toHaveTextContent("+450 value");
  });

  it("shows the deadline as a muted status after it passes, with no trade button", async () => {
    const data: DashboardResponse = {
      ...FIXTURE,
      items: [{ ...FIXTURE.items[0], presentation: TRADE_PRESENTATION } as unknown as DashboardResponse["items"][number]],
      trade_window: { trade_deadline_week: 11, current_week: 12, trade_deadline_passed: true, message: "x" },
    };
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={data} />);
    const row = await screen.findByTestId("overview-trades");
    expect(row).toHaveTextContent("Trade deadline passed");
    expect(within(row).queryByTestId("overview-primary")).not.toBeInTheDocument();
  });

  it("never invents a deadline: no trade window means no deadline note", async () => {
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);
    await screen.findByTestId("overview-playoffs");
    expect(screen.queryByText(/Deadline (Wk|this week|passed)|Trade deadline/i)).not.toBeInTheDocument();
  });

  it("counts each lineup problem in the Lineup row (Fix opens the planner) and puts the best move in the Today hero", async () => {
    const spy = matchupMock([
      { slot: "RB", start: player("s1", "Sam Ortiz", "RB"), over: player("o1", "Jordan Reyes", "RB", "Out"), over_reason: "ruled_out", gain: 11.2, locked: false },
      { slot: "WR", start: player("s2", "Dre Kline", "WR"), over: player("o2", "Marcus Bell", "WR", "Questionable"), over_reason: null, gain: 9.8, locked: false },
      { slot: "QB", start: player("s3", "Cal Murray", "QB"), over: player("o3", "Tyler Voss", "QB", "Doubtful"), over_reason: "ruled_out", gain: 14.1, locked: true },
    ]);
    vi.spyOn(api, "getMyTeamNeeds").mockRejectedValue(new Error("x"));
    vi.spyOn(api, "getTeamRankings").mockRejectedValue(new Error("x"));
    try {
      render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, items: [] }} />);
      const row = await screen.findByTestId("overview-lineup");
      await waitFor(() => expect(row).toHaveTextContent("2 to fix"));
      // The locked move (his game started: the shared lock rule) is never counted or offered.
      expect(within(row).getByTestId("overview-primary")).toHaveTextContent("Fix");
      expect(within(row).getByTestId("overview-primary")).toHaveAttribute("href", expect.stringContaining("plan=all"));
      // Its tap lists each fix with its own Swap.
      fireEvent.click(within(row).getByTestId("overview-lineup-toggle"));
      const swaps = within(screen.getByTestId("overview-lineup-panel")).getAllByTestId("overview-detail-action");
      expect(swaps).toHaveLength(2);
      expect(screen.getByTestId("overview-lineup-panel")).toHaveTextContent("start Ortiz (+11.2)");
      expect(swaps[0]).toHaveAttribute("href", expect.stringContaining("plan=swap&out=o1&in=s1"));
      // The best move is Today's hero (it moved off the matchup card): names as "J. Surname", the gain as the one big number, and its
      // button opens the planner on the same swap.
      const hero = screen.getByTestId("today-priority");
      expect(hero).toHaveTextContent(/Start \w\. Ortiz over \w\. Reyes/);
      expect(within(hero).getByTestId("today-priority-gain")).toHaveTextContent("+11.2");
      expect(within(hero).getByTestId("hero-card-action")).toHaveAttribute("href", expect.stringContaining("plan=swap&out=o1&in=s1"));
      expect(screen.queryByTestId("today-matchup-move")).not.toBeInTheDocument();
      expect(screen.queryByText(/Nothing needs you/)).not.toBeInTheDocument();
      const card = screen.getByTestId("today-matchup");
      expect(card).toHaveTextContent("Week 10");
      expect(card).toHaveTextContent("Shiesty");
      expect(screen.getByTestId("today-matchup-score")).toHaveTextContent("109.7");
      expect(screen.getByTestId("today-matchup-opp-score")).toHaveTextContent("136.9");
      expect(screen.getByTestId("today-matchup-win")).toHaveTextContent("3% to win");
      // The lead line sits in the score card's status (Today has no title that says it).
      expect(screen.getByTestId("today-matchup-status")).toHaveTextContent("Trailing by 27.2");
      // Losing is never red and never amber: the trailing side is just the muted number.
      expect(card.innerHTML).not.toContain("--color-danger");
      expect(card.innerHTML).not.toContain("--color-warning");
      expect(within(card).getByTestId("today-matchup-toggle")).toHaveAttribute("aria-expanded", "false");
      // The matchup card sits directly above the overview.
      const html = document.body.innerHTML;
      expect(html.indexOf("today-matchup")).toBeLessThan(html.indexOf("today-overview"));
    } finally {
      spy.mockRestore();
    }
  });

  it("shows the top waiver add with its cut and bid, and Claim opens Waivers on that player", async () => {
    const wItem = { ...FIXTURE.items[0], headline: "Add Jo Add", destination: "waivers", route_player_id: "w1", route_player_name: "Jo Add", route_player_position: "WR", presentation: null } as unknown as DashboardResponse["items"][number];
    vi.spyOn(api, "getLeagueWaivers").mockResolvedValue({
      priority_adds: [{ player_id: "w1", faab: { low_bid: 4, high_bid: 7, dollars_known: true }, drop_suggestion: { drop: { player_id: "d1", name: "Dan Drop", position: "RB", action: "drop" } } }],
      faab_enabled: true,
    } as unknown as Awaited<ReturnType<typeof api.getLeagueWaivers>>);
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, items: [wItem] }} />);
    const row = await screen.findByTestId("overview-waivers");
    await waitFor(() => expect(row).toHaveTextContent(/drop D\. Drop/));
    expect(row).toHaveTextContent("Jo Add");
    expect(row).toHaveTextContent("Bid $4–$7");
    expect(within(row).getByTestId("overview-primary")).toHaveTextContent("Claim");
    expect(within(row).getByTestId("overview-primary")).toHaveAttribute("href", expect.stringContaining("/waivers/abc?name=Dynasty+Overlords&playerId=w1"));
  });

  it("with no Priority Add the waiver tile shows the Waiver Board's best move (it used to say \"No adds worth it\")", async () => {
    const board = { best_move: { player_id: "cuff", name: "Back Up", category: "stashes", add_drop: { add: { player_id: "cuff" }, drop: null } }, total: 2, counts: { upgrades: 0, streamers: 0, stashes: 2, block: 0, next_year: 0, dynasty_upside: 0, swap: 0 }, needs: 0, no_need: true };
    const read = vi.spyOn(api, "getLeagueWaivers").mockResolvedValue({ priority_adds: [], faab_enabled: true, waiver_board: board } as unknown as Awaited<ReturnType<typeof api.getLeagueWaivers>>);
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, items: [] }} />);
    const row = await screen.findByTestId("overview-waivers");
    // Until the read answers the row says so, never a false "no adds".
    expect(row).not.toHaveTextContent("No adds worth it");
    await waitFor(() => expect(screen.getByTestId("overview-waivers")).toHaveTextContent("Back Up"));
    expect(screen.getByTestId("overview-waivers")).not.toHaveTextContent("No adds worth it");
    expect(read).toHaveBeenCalledWith("abc", expect.any(String), 25);
  });

  it("with no Priority Add and an unreadable waivers read the tile says so instead of \"No adds worth it\"", async () => {
    vi.spyOn(api, "getLeagueWaivers").mockRejectedValue(new Error("down"));
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, items: [] }} />);
    const row = await screen.findByTestId("overview-waivers");
    await waitFor(() => expect(screen.getByTestId("overview-waivers")).toHaveTextContent("Waiver board unavailable right now"));
    expect(screen.getByTestId("overview-waivers")).not.toHaveTextContent("No adds worth it");
  });

  it("the waiver tile does not flip between the first Dashboard pass and the full pass (waiver_opportunity vs top_priority)", async () => {
    const wTile = { ...FIXTURE.items[0], headline: "Add Jo Add", destination: "waivers", route_player_id: "w1", route_player_name: "Jo Add", route_player_position: "WR", presentation: null };
    const trade = { ...FIXTURE.items[0], headline: "Get a QB", destination: "trade_hub", recommendation_id: "t", presentation: TRADE_PRESENTATION };
    vi.spyOn(api, "getLeagueWaivers").mockResolvedValue({ priority_adds: [{ player_id: "w1", faab: null }], faab_enabled: false } as unknown as Awaited<ReturnType<typeof api.getLeagueWaivers>>);
    // First pass: the waiver tile is the primary recommendation. Full pass: the trade tile outranks it and the same waiver
    // tile arrives as a waiver_opportunity. The row must read the same.
    const first = { ...FIXTURE, trade_ideas_deferred: true, items: [{ ...wTile, category: "top_priority" }] } as unknown as DashboardResponse;
    const full = { ...FIXTURE, items: [{ ...trade, category: "top_priority" }, { ...wTile, category: "waiver_opportunity" }] } as unknown as DashboardResponse;
    const view = render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={first} />);
    await waitFor(() => expect(screen.getByTestId("overview-waivers")).toHaveTextContent("Jo Add"));
    view.rerender(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={full} />);
    expect(screen.getByTestId("overview-waivers")).toHaveTextContent("Jo Add");
    expect(screen.getByTestId("overview-waivers")).not.toHaveTextContent("No adds worth it");
    expect(within(screen.getByTestId("overview-waivers")).getByTestId("overview-primary")).toHaveTextContent("Claim");
  });

  it("News: the newest item about your players with its age and one action; league-wide headlines never appear", async () => {
    const mk = (over: Record<string, unknown>) => ({ title: "t", link: null, source: "", summary: "", published_ts: Date.now() / 1000 - 3 * 3600, event_type: "injury/status", speculative: false, alert_key: "k", read: false, matched_player: "Jordan Reyes", matched_player_id: "p1", matched_player_position: "RB", matched_player_team: "SF", matched_player_tier: "starter", relevance_reason: "", roster_relationship: "starter", ...over });
    vi.spyOn(api, "getLeagueAlerts").mockResolvedValue({ ok: true, reason: "", items: [mk({ alert_key: "lw", title: "League-wide headline", matched_player_id: null, matched_player: null, roster_relationship: null, published_ts: Date.now() / 1000 - 60 }), mk({ title: "Reyes ruled OUT" })] } as unknown as Awaited<ReturnType<typeof api.getLeagueAlerts>>);
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);
    // The News row leaves the quiet status card when its item arrives, so it is a new element: read it again once it has filled in.
    await waitFor(() => expect(screen.getByTestId("overview-news")).toHaveTextContent("Reyes ruled OUT"));
    const row = screen.getByTestId("overview-news");
    expect(row).toHaveTextContent("3h ago · 1 new");
    expect(row).not.toHaveTextContent("League-wide headline");
    // Its one action and the full feed (and the watchlist) sit behind the tile's tap.
    fireEvent.click(within(row).getByTestId("overview-news-toggle"));
    const panel = screen.getByTestId("overview-news-panel");
    expect(within(panel).getByTestId("overview-primary")).toHaveTextContent("Swap");
    expect(within(panel).getByTestId("overview-primary")).toHaveAttribute("href", expect.stringContaining("/matchup/abc?name=Dynasty+Overlords&plan=all"));
    expect(await within(panel).findByTestId("dashboard-alerts")).toBeInTheDocument();
  });

  it("News says why when the feed cannot load", async () => {
    vi.spyOn(api, "getLeagueAlerts").mockRejectedValue(new Error("down"));
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);
    expect(await screen.findByText("News could not load. Try again soon.")).toBeInTheDocument();
    expect(within(screen.getByTestId("overview-news")).getByTestId("overview-state")).toHaveAttribute("data-state", "muted");
  });

  it("#alerts (the header bell) opens the News row onto the full feed", async () => {
    vi.spyOn(api, "getLeagueAlerts").mockResolvedValue({ ok: true, reason: "", items: [{ title: "Reyes ruled OUT", link: null, source: "", summary: "", published_ts: Date.now() / 1000, event_type: "injury/status", speculative: false, alert_key: "k", read: false, matched_player: "Jordan Reyes", matched_player_id: "p1", matched_player_position: "RB", matched_player_team: "SF", matched_player_tier: "starter", relevance_reason: "", roster_relationship: "starter" }] } as unknown as Awaited<ReturnType<typeof api.getLeagueAlerts>>);
    window.location.hash = "#alerts";
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);
    const row = await screen.findByTestId("overview-news");
    expect(row).toHaveAttribute("id", "alerts");
    expect(await within(screen.getByTestId("overview-news-panel")).findByTestId("dashboard-alerts")).toBeInTheDocument();
  });

  it("Next week: a starter on bye next week is amber with a Plan button; a bye further out is not 'next week'", async () => {
    const bye = (week: number) => ({ ...FIXTURE.items[0], category: "watch", headline: "Bye Week Cover", supporting_context: "Bye Week Cover", destination: "waivers", route_player_id: "cd", route_player_name: "Cee Dee", route_player_position: "WR", route_player_team: "DAL", presentation: { bye_cover: { week, slot_label: "WR1" } } }) as unknown as DashboardResponse["items"][number];
    const base: DashboardResponse = { ...FIXTURE, this_week: { mode: "in_season", week: 8, rows: [], next_action: null } };
    const a = render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...base, items: [bye(9)] }} />);
    const row = await screen.findByTestId("overview-nextWeek");
    expect(row).toHaveTextContent("1 bye in Wk 9");
    expect(within(row).getByTestId("overview-state")).toHaveAttribute("data-state", "act");
    fireEvent.click(within(row).getByTestId("overview-nextWeek-toggle"));
    const panel = screen.getByTestId("overview-nextWeek-panel");
    expect(panel).toHaveTextContent("Dee on bye in Wk 9 (WR1)");
    expect(within(panel).getByTestId("overview-primary")).toHaveTextContent("Plan");
    expect(within(panel).getByTestId("overview-primary")).toHaveAttribute("href", "/gm-plan/abc?name=Dynasty%20Overlords");
    a.unmount();
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...base, items: [bye(11)] }} />);
    expect(await screen.findByTestId("overview-nextWeek")).toHaveTextContent("0 byes in Wk 9");
  });

  it("when the server has nothing for Today (not connected) the rows stay, muted, with the reason", async () => {
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={{ ...FIXTURE, items: [], team_snapshot: null, reason: "no_sleeper_username_linked" }} />);
    await screen.findByTestId("overview-rows");
    expect(rowKeys()).toEqual(ROW_KEYS);
    const waivers = screen.getByTestId("overview-waivers");
    expect(waivers).toHaveTextContent(/Sleeper/);
    expect(within(waivers).getByTestId("overview-state")).toHaveAttribute("data-state", "muted");
    expect(screen.getByTestId("overview-playoffs")).toHaveTextContent("Standings not available yet");
  });

  it("the sample league's Today is fully populated from the fictional fixtures: matchup hero, lineup faces, playoffs ring, waiver add + drop, trade faces, news, next week", () => {
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Sample" data={FIXTURE} sample={{ onBlockedLink: () => {} }} />);
    expect(rowKeys()).toEqual(ROW_KEYS);
    const hero = screen.getByTestId("today-matchup");
    expect(hero).toHaveTextContent("Example Eagles");
    expect(hero).toHaveTextContent("62% to win");
    expect(screen.getByTestId("today-priority")).toHaveTextContent("Start T. Exampleton over M. Testwell");
    expect(within(screen.getByTestId("overview-lineup")).getByTestId("overview-faces").children.length).toBeGreaterThan(1);
    expect(screen.getByTestId("overview-lineup")).toHaveTextContent("starters active");
    expect(screen.getByTestId("overview-playoffs")).toHaveTextContent("3rd");
    const waivers = screen.getByTestId("overview-waivers");
    expect(waivers).toHaveTextContent("Pat Handcuffer");
    expect(within(waivers).getByTestId("overview-drop")).toHaveTextContent("Testwell");
    const trades = screen.getByTestId("overview-trades");
    expect(trades).toHaveTextContent("Team Placeholder");
    expect(within(trades).getAllByTestId("overview-faces")).toHaveLength(2);
    expect(screen.getByTestId("overview-news")).toHaveTextContent("Snap share");
    expect(screen.getByTestId("overview-nextWeek")).toHaveTextContent("1");
    // Nothing reads as unavailable or switched off, and every tile stays labelled sample through the page note.
    for (const key of ROW_KEYS) expect(screen.getByTestId(`overview-${key}`)).not.toHaveTextContent(/unavailable|is off/i);
    for (const key of ROW_KEYS) expect(screen.getByTestId(`overview-${key}`).getAttribute("data-tile-mode")).toBe("full");
  });

  it("sample links are inert: a tap on one reports the 'connect your league' prompt instead of navigating", () => {
    const blocked = vi.fn();
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Sample" data={FIXTURE} sample={{ onBlockedLink: blocked }} />);
    fireEvent.click(screen.getByTestId("overview-see-all"));
    expect(blocked).toHaveBeenCalledTimes(1);
  });

  it("no collapsed module on Today is an empty header (module template rule)", async () => {
    matchupMock([{ slot: "RB", start: player("s1", "Sam Ortiz", "RB"), over: player("o1", "Jordan Reyes", "RB", "Out"), over_reason: "ruled_out", gain: 11.2, locked: false }]);
    const { container } = render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);
    await screen.findByTestId("overview-lineup-toggle");
    expect(container.querySelectorAll('button[aria-expanded="false"]').length).toBeGreaterThan(1);
    expect(collapsedModuleProblems(container)).toEqual([]);
  });

  it("keeps League activity, Guess the Player and League type off Today", () => {
    render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);
    expect(screen.queryByTestId("dashboard-more")).not.toBeInTheDocument();
    expect(screen.queryByText("League type")).not.toBeInTheDocument();
    for (const id of ["more-league-activity", "more-guess-player", "more-name-match"]) expect(screen.queryByTestId(id)).not.toBeInTheDocument();
  });

  it("shows the direction check-in the server asks for, on the real Dashboard only (not the sample preview)", async () => {
    const spy = vi.spyOn(api, "getDirectionCheckin").mockResolvedValue({
      ok: true, show: true, reason: "", moment: "midseason", moment_key: "2026:midseason", stance: "balanced", stance_label: "Balanced",
      options: [{ value: "competing", label: "Competing" }], headline: "Midseason: still Balanced?", body: "Does Balanced still describe your team?",
    });
    try {
      const { unmount } = render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Dynasty Overlords" data={FIXTURE} />);
      expect(await screen.findByTestId("direction-checkin")).toHaveTextContent("Midseason: still Balanced?");
      expect(spy).toHaveBeenCalledWith("abc");
      unmount();
      spy.mockClear();
      render(<DashboardContent lens="Dynasty" leagueId="abc" leagueName="Sample" data={FIXTURE} sample={{ onBlockedLink: () => {} }} />);
      expect(spy).not.toHaveBeenCalled();
      expect(screen.queryByTestId("direction-checkin")).not.toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });
});
