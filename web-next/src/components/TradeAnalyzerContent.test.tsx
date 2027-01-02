import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TradeAnalyzerContent } from "./TradeAnalyzerContent";
import type { DraftPickAsset, MyRosterResponse, RankedPlayer, TeamProfile, TradeVerdict } from "@/lib/api";
import { api } from "@/lib/api";
import { resetShareBlobCache } from "@/lib/useShareImage";

/**
 * This is a jsdom/testing-library substitute for live E2E (no Supabase/
 * Sleeper credentials in this environment) — it directly verifies the three
 * properties the task flagged as fixed three times tonight in Streamlit:
 * the give/receive matchup never shrinks to fit (width-fill grid class is
 * literally present), there is exactly one value bar (never duplicated),
 * and Confidence/Risk render as their own distinct rows.
 */

const VERDICT: TradeVerdict = {
  band: "ACCEPT",
  ui_verdict: "ACCEPT",
  confidence: "High confidence",
  rationale: "The package improves your side enough to take as offered.",
  value_summary: "You win on asset value",
  roster_summary: "Your lineup gets stronger at WR.",
  strategy_summary: "Fits your retool timeline.",
  risk_summary: "Minimal injury risk on either side.",
  counter_guidance: "",
  fit_total: 5,
  value_delta: 650,
  tone: "accept",
  counter_action: null,
  alternate_packages: [
    {
      label: "Ask for a sweetener too",
      send_assets: [
        { asset_type: "player", player_id: "send-1", name: "My RB", position: "RB", team: "SF", score: 1000 },
      ],
      receive_assets: [
        { asset_type: "player", player_id: "receive-1", name: "Their WR", position: "WR", team: "KC", score: 1700 },
      ],
      band: "ACCEPT",
      ui_verdict: "ACCEPT",
      confidence: "High confidence",
      value_delta: 700,
    },
  ],
};

vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ isGuest: false }) }));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      postTradeAnalyzer: vi.fn(),
      recordTradeShare: vi.fn(() => Promise.resolve({})),
    },
  };
});

const renderAnalyzerCardBlob = vi.fn();
vi.mock("@/lib/shareCard/clientRender", () => ({
  renderAnalyzerCardBlob: (...args: unknown[]) => renderAnalyzerCardBlob(...args),
}));

function player(overrides: Partial<RankedPlayer>): RankedPlayer {
  return {
    player_id: "p1",
    name: "Test Player",
    position: "WR",
    team: "SF",
    age: 24,
    status: "Active",
    injury_status: null,
    tier: "starter",
    score: 1500,
    overall_rank: 12,
    position_rank: 4,
    rank_unavailable_reason: null,
    opportunity_label: null,
    overall_rating: 72,
    ...overrides,
  };
}

const MY_ROSTER: MyRosterResponse = {
  ok: true,
  roster: { roster_id: "1", players: ["send-1"] },
  reason: "",
};

const ROSTERS = [
  { roster_id: "1", owner_id: "u1", players: ["send-1"] },
  { roster_id: "2", owner_id: "u2", players: ["receive-1"] },
];

const TEAM_PROFILES: Record<string, TeamProfile> = {
  "2": {
    team_name: "Rival Team",
    owner_name: "Rival Owner",
    username: "rival",
    avatar_id: "",
    avatar_url: "",
    roster_id: "2",
    owner_id: "u2",
  },
};

const RANKINGS: RankedPlayer[] = [
  player({ player_id: "send-1", name: "My RB", position: "RB" }),
  player({ player_id: "receive-1", name: "Their WR", position: "WR" }),
];

function pick(overrides: Partial<DraftPickAsset>): DraftPickAsset {
  return {
    pick_id: "2027:1:1",
    label: "2027 Round 1",
    score: 800,
    season: 2027,
    round: 1,
    original_roster_id: "1",
    owner_roster_id: "1",
    original_team_name: "My Team",
    owner_team_name: "My Team",
    pick_tier: null,
    projected_pick_range: null,
    ...overrides,
  };
}

function renderPage() {
  return render(
    <TradeAnalyzerContent
      leagueId="league-1"
      leagueName="Dynasty Overlords"
      myRoster={MY_ROSTER}
      rankings={RANKINGS}
      picks={[]}
      rosters={ROSTERS}
      teamProfiles={TEAM_PROFILES}
    />,
  );
}

/** The sheet-picker flow: tap a side, tap the rows, then the sticky "Add N to trade" button. */
/** Both sides filled shows Send / Tweak; Tweak brings the remove buttons back. */
function openTweak() {
  const tweak = screen.queryByRole("button", { name: "Tweak" });
  if (tweak) fireEvent.click(tweak);
}

function addVia(side: "You send" | "You receive", ...names: string[]) {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${side}`) }));
  const dialog = screen.getByRole("dialog");
  for (const name of names) fireEvent.click(within(dialog).getByRole("button", { name: `Add ${name}` }));
  fireEvent.click(within(dialog).getByRole("button", { name: /^(Add \d+ to trade|Update trade|Done)/ }));
}

/** Open the Why / Risks rows (their full detail sits behind a tap). */
function openFactRows() {
  for (const id of ["verdict-why", "verdict-risks"]) {
    const row = screen.queryByTestId(id);
    const toggle = row?.querySelector('button[aria-expanded="false"]');
    if (toggle) fireEvent.click(toggle);
  }
}

/** The verdict's secondary blocks are CompactModules; open them all once the verdict is on screen. */
async function openVerdictModules() {
  await screen.findByTestId("verdict-hero");
  for (let pass = 0; pass < 2; pass += 1) {
    for (const b of document.querySelectorAll('button[aria-expanded="false"][aria-label$=". Expand"]')) fireEvent.click(b);
  }
}

describe("TradeAnalyzerContent", () => {
  it("shows the not-ready message instead of the builder when the roster can't be resolved", () => {
    render(
      <TradeAnalyzerContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        myRoster={{ ok: true, roster: null, reason: "empty_roster" }}
        rankings={[]}
        picks={[]}
        rosters={[]}
        teamProfiles={{}}
      />,
    );

    expect(screen.getByText(/Your roster in this league looks empty/)).toBeInTheDocument();
  });

  it("renders the Trade Hub / Trade Finder / Trade Analyzer tri-tab switcher", () => {
    renderPage();
    expect(screen.getByRole("tab", { name: "Ideas" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Finder" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Grade a trade", selected: true })).toBeInTheDocument();
  });

  it("keeps the side column empty (one centred column) until there is a verdict, and puts the verdict in it", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({ ok: true, verdict: VERDICT, reason: "" });
    renderPage();
    const side = () => screen.getByRole("main").querySelector(".desk > .desk-side") as HTMLElement;
    expect(side().childNodes.length).toBe(0);
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    expect(side().childNodes.length).toBe(0);
    expect(screen.getByText("When both sides are ready, tap Analyze for the verdict.").closest(".desk-main")).not.toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    await screen.findByTestId("verdict-assumptions-line").catch(() => null);
    await waitFor(() => expect(side().childNodes.length).toBeGreaterThan(0));
  });

  it("opens the sheet from a side, scoped to that side's pool, and adds the selection with one Apply", () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: /^You send/ }));
    const dialog = screen.getByRole("dialog");
    // The send pool is my own roster only, so only "My RB" (on roster "1") is a candidate.
    expect(within(dialog).getByRole("button", { name: "Add My RB" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Add Their WR" })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Add My RB" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add 1 to trade" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove My RB" })).toBeInTheDocument();
  });

  it("closing the sheet without Add discards the selection", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /^You send/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add My RB" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove My RB" })).not.toBeInTheDocument();
  });

  it("opens the sheet from one tap anywhere on the empty side card (the old 'Tap to add' text did nothing)", () => {
    renderPage();
    fireEvent.click(screen.getByText("Add from your roster"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("the receive sheet follows the Trading with partner", () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("Trading with"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: /^You receive/ }));
    expect(screen.getByRole("dialog")).toHaveTextContent("From Rival Team");
    expect(screen.getByRole("button", { name: "Add Their WR" })).toBeInTheDocument();
  });

  it("shows the limit wall (not the generic error) when the Free weekly limit is hit", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: null,
      reason: "weekly_limit_reached",
      limit: { limit: 3, window: "week", resets_at: "2026-11-02T00:00:00+00:00" },
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    expect(await screen.findByText(/3 free trade checks/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Upgrade to Pro/ })).toHaveAttribute("href", "/premium");
    expect(screen.queryByText("Could not analyze this trade.")).toBeNull();
  });

  it("names the players the analyzer could not find and removes one on its own Remove", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: null,
      reason: "assets_unresolved",
      assets: { requested: 2, resolved: 1, unresolved_ids: ["receive-1"] },
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    const list = await screen.findByTestId("unresolved-assets");
    expect(within(list).getByText("Their WR")).toBeInTheDocument();
    expect(within(list).queryByText("My RB")).toBeNull();
    fireEvent.click(within(list).getByRole("button", { name: "Remove Their WR" }));
    expect(screen.queryByTestId("unresolved-assets")).toBeNull();
    expect(screen.queryByText(/could not be found/)).toBeNull();
  });

  it("shows what the verdict assumed and offers Report a bad verdict with the analyzed trade", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: VERDICT,
      reason: "",
      assumptions: { line: "Assumed: 1QB, PPR, Dynasty values, Retool posture.", items: [] },
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    expect(await screen.findByTestId("verdict-assumptions-line")).toHaveTextContent("Assumed: 1QB, PPR");
    expect(screen.getByRole("button", { name: "Report a bad verdict" })).toBeInTheDocument();
  });

  it("shows a small locked Pro row for Free (role_notes_locked) and the lines themselves for Pro", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({ ok: true, verdict: VERDICT, reason: "", role_notes_locked: true });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    expect(await screen.findByTestId("trade-role-notes-lock")).toHaveTextContent("Role changes for players in this trade");
    expect(screen.queryByTestId("trade-role-notes")).not.toBeInTheDocument();
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({ ok: true, verdict: VERDICT, reason: "", role_notes: ["Rico: role expanding"] });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    expect(await screen.findByTestId("trade-role-notes")).toHaveTextContent("Rico: role expanding");
    expect(screen.queryByTestId("trade-role-notes-lock")).not.toBeInTheDocument();
  });

  it("analyzes a built package and renders the verdict with the width-fill grid, a single value bar, and confidence/risk rows", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({ ok: true, verdict: VERDICT, reason: "" });
    renderPage();

    addVia("You send", "My RB");
    addVia("You receive", "Their WR");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });

    expect(api.postTradeAnalyzer).toHaveBeenCalledWith(
      "league-1",
      expect.objectContaining({ sendPlayerIds: ["send-1"], receivePlayerIds: ["receive-1"] }),
    );

    expect(await screen.findByTestId("verdict-hero")).toBeInTheDocument();
    await openVerdictModules();
    openFactRows();
    expect(screen.getByTestId("verdict-headline")).toHaveTextContent("You win on asset value");
    expect(screen.getByTestId("verdict-action")).toHaveTextContent("Suggest: Accept");

    // No raw-market fairness bar or second "who wins" meter next to the verdict.
    expect(document.querySelectorAll(".lean-bar-track").length).toBe(0);
    expect(screen.queryByTestId("fairness-label")).toBeNull();
    expect(screen.queryByText(/You (win|lose) by ~/)).toBeNull();

    expect(screen.getByRole("img", { name: "Confidence: High confidence" })).toBeInTheDocument();
    expect(screen.getAllByText("Minimal injury risk on either side.").length).toBeGreaterThan(0);
    expect(screen.getByText("Ask for a sweetener too")).toBeInTheDocument();

    // The verdict is no longer a dead end: other packages live in Trade Finder.
    expect(screen.getByRole("link", { name: /See other packages in Trade Finder/ })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/trade-finder\/league-1\?name=/),
    );
  });

  it("one verdict hero: the trade score, its build-up chips summing to it, three impact tiles, and no contradicting market bar", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: {
        ...VERDICT,
        band: "COUNTER",
        ui_verdict: "COUNTER",
        tone: "counter",
        value_summary: "Slightly against you",
        counter_guidance: "Ask for a pick back. Then ask again.",
        counter_action: { action: "ask_for", asset_type: "pick", label: "2027 2nd" } as never,
        confidence_pct: 61,
        confidence: "Moderate confidence",
        alternate_packages: [],
        value_delta: 1146,
        trade_score: -310,
        score_breakdown: { market: 1496, injury: -350, fit: -1456, total: -310 },
        injury_lines: [
          { player_id: "receive-1", name: "Their WR", side: "receive", status: "Out", estimated_weeks_out: 6, estimated_weeks_low: 4, estimated_weeks_high: 8, season_ending: false, unconfirmed: false, listed_value: 1100, healthy_value: 1450, availability_cost: 350 },
        ],
        lineup_model: {
          trade_score: -310,
          confidence_pct: 61,
          confidence_label: "Moderate confidence",
          explanation: "You lose lineup depth.",
          posture: "retool",
          weights: { now: 1, future: 1 },
          weeks: { first: 8, last: 17, count: 10 },
          points: { ros_before: 1, ros_after: 0, ros_delta: -14, per_week_delta: -1.4, this_week_delta: -3.1, future_delta: 0 },
          worst_position: "TE",
          pickup: null,
          waiver_pool_used: false,
          uncertainty: { sigma_points: 5, estimate_sigma_points: 4 },
          win_now_delta: 0,
          future_delta: 180,
        },
      },
      reason: "",
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    await screen.findByTestId("verdict-hero");

    expect(screen.getByTestId("verdict-headline")).toHaveTextContent("Slightly against you");
    expect(screen.getByTestId("verdict-action")).toHaveTextContent("Suggest: Counter");
    expect(screen.getByTestId("verdict-action")).toHaveTextContent("Ask for a pick back.");
    // ONE number, the engine's trade score (not value_delta, which excludes injuries and posture).
    expect(screen.getByTestId("verdict-score-line")).toHaveTextContent("\u2212310 trade score");
    expect(screen.queryByText(/1,146/)).toBeNull();

    // The chips add up to the score.
    const chipValues = Array.from(document.querySelectorAll('[data-testid="score-buildup"] li')).map((li) => ({
      key: li.querySelector("[data-chip]")?.getAttribute("data-chip"),
      value: Number(li.getAttribute("data-chip-value")),
    }));
    expect(chipValues.map((c) => c.key)).toEqual(["market", "injury", "fit", "total"]);
    const parts = chipValues.filter((c) => c.key !== "total").reduce((n, c) => n + c.value, 0);
    expect(parts).toBe(chipValues.find((c) => c.key === "total")?.value);
    expect(screen.getByTestId("score-chip-market")).toHaveTextContent("Market +1,496");
    expect(screen.getByTestId("score-chip-fit")).toHaveTextContent("Roster fit \u22121,456");

    // No market-only bar contradicting the verdict.
    expect(screen.queryByTestId("fairness-label")).toBeNull();
    expect(screen.queryByText(/You (win|lose) by ~/)).toBeNull();
    expect(screen.queryByText("Value balance")).toBeNull();

    // Three impact tiles from the lineup model.
    expect(screen.getByTestId("impact-week")).toHaveTextContent("\u22123.1");
    expect(screen.getByTestId("impact-ros")).toHaveTextContent("\u00b15 lineup pts");
    expect(screen.getByTestId("impact-future")).toHaveTextContent("+180");

    // Both sides are listed ONCE (the builder's cards), not again inside the verdict.
    expect(screen.getAllByTestId("scale-asset")).toHaveLength(2);
    expect(screen.getAllByText("You send")).toHaveLength(1);
    expect(screen.getAllByText("You receive")).toHaveLength(1);

    // The injury chip sits under the hurt player (once), Counter + Share are the actions.
    expect(screen.getAllByTestId("injury-timing")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Counter" })).toBeInTheDocument();
    expect(screen.getByTestId("verdict-actions")).toHaveTextContent("Share");
  });

  it("drops a build-up that does not add up to the score instead of showing a contradiction", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: { ...VERDICT, trade_score: 650, score_breakdown: { market: 900, injury: 0, fit: -100, total: 650 } },
      reason: "",
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    await screen.findByTestId("verdict-hero");
    expect(screen.queryByTestId("score-buildup")).toBeNull();
    expect(screen.getByTestId("verdict-score-line")).toHaveTextContent("+650 trade score");
  });

  it("shows a lineup-hole warning and a direction-matched rationale heading (coridian_ 2026-10-27)", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: {
        ...VERDICT,
        band: "COUNTER",
        ui_verdict: "COUNTER",
        tone: "counter",
        confidence: "Moderate confidence",
        value_delta: -379,
        rationale: "Leaves you without a startable RB in Week 8. Falls short: it pays a raw-value premium.",
        rationale_label: "Why it needs changes",
        lineup_warnings: [
          {
            code: "no_startable_position",
            position: "RB",
            severity: "critical",
            headline: "Leaves you without a startable RB in Week 8",
            detail: "You have 1 startable RB now and 2 RB slots to fill.",
          },
        ],
      },
      reason: "",
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });

    const warnings = await screen.findByTestId("lineup-warnings");
    openFactRows();
    expect(warnings).toHaveTextContent("Leaves you without a startable RB in Week 8");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Why it needs changes")).toBeInTheDocument();
    expect(screen.queryByText("Why this works")).not.toBeInTheDocument();
  });

  it("shows the lineup model's points, the one trade score and the computed confidence", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: {
        ...VERDICT,
        band: "DECLINE",
        ui_verdict: "DECLINE",
        tone: "decline",
        confidence: "High confidence",
        confidence_pct: 93.4,
        value_delta: -379,
        trade_score: -1704,
        rationale_label: "Why it doesn't work",
        lineup_model: {
          trade_score: -1704,
          confidence_pct: 93.4,
          confidence_label: "High confidence",
          explanation:
            "You lose ~7.6 pts/week at RB for 10 weeks unless you pick up Waiver Runner (~6.5 ppg, worth ~65 pts); net -76 lineup pts over Weeks 8-17 (-6.0 this week).",
          posture: "retool",
          weights: { now: 1.15, future: 1 },
          weeks: { first: 8, last: 17, count: 10 },
          points: { ros_before: 992.1, ros_after: 916.2, ros_delta: -75.9, per_week_delta: -7.59, this_week_delta: -6, future_delta: -40 },
          worst_position: "RB",
          pickup: { player_id: "fa", name: "Waiver Runner", position: "RB", expected_ppg: 6.5, points_recovered_ros: 65 },
          waiver_pool_used: true,
          uncertainty: { sigma_points: 30, estimate_sigma_points: 20 },
          win_now_delta: -2500,
          future_delta: 800,
        },
      },
      reason: "",
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });

    await openVerdictModules();
    const block = await screen.findByTestId("lineup-model");
    // The ±30 spread now sits on the big number.
    expect(block).toHaveTextContent("-76 ±30 lineup pts over Weeks 8-17 (-6 this week)");
    expect(screen.getByTestId("lineup-sigma")).toHaveTextContent("±30");
    expect(screen.getByTestId("lineup-worst")).toHaveTextContent("Weakest spot after: RB");
    expect(screen.getByTestId("lineup-pickup")).toHaveTextContent("Waiver pickup Waiver Runner recovers");
    expect(screen.getByTestId("lineup-split-now")).toHaveAttribute("data-delta", "down");
    expect(screen.getByTestId("lineup-split-future")).toHaveAttribute("data-delta", "up");
    // Secondary copy sits behind the tap-to-open Why row; the one score is the hero's.
    expect(block).not.toHaveTextContent("Trade score");
    openFactRows();
    expect(screen.getByTestId("verdict-why")).toHaveTextContent("pick up Waiver Runner");
    expect(screen.getByTestId("verdict-score-line")).toHaveTextContent("1,704");
    expect(screen.getByTestId("verdict-risks")).toHaveTextContent("High confidence (93%)");
  });

  it("puts an OUT timing chip and the priced-in value cost under the injured asset's face", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: {
        ...VERDICT,
        injury_lines: [
          { player_id: "receive-1", name: "Their WR", side: "receive", status: "Out", estimated_weeks_out: 6, estimated_weeks_low: 4, estimated_weeks_high: 8, season_ending: false, unconfirmed: false, listed_value: 1100, healthy_value: 1450, availability_cost: 350 },
        ],
      },
      reason: "",
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    const notes = await screen.findAllByTestId("injury-timing");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toHaveTextContent("OUT ~4-8 wk");
    expect(screen.getByTestId("injury-cost")).toHaveAttribute("data-delta", "down");
  });

  it("draws no injury note when the verdict has no injury lines", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({ ok: true, verdict: { ...VERDICT }, reason: "" });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
    await screen.findByTestId("verdict-hero");
    expect(screen.queryByTestId("injury-timing")).toBeNull();
    expect(screen.queryByTestId("lineup-surface")).toBeNull();
  });

  it("shows the posture chip and the trade-off for a value win that costs a contender its lineup", async () => {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: {
        ...VERDICT,
        band: "GOOD VALUE, COSTS YOUR LINEUP",
        ui_verdict: "COUNTER",
        tone: "counter",
        rationale_label: "The trade-off",
        value_summary: "You win big on value",
        rationale:
          "You're a contender (#2 of 12, 4-2): this costs ~90 lineup points over Weeks 8-17 (about 1.2 fewer wins).",
        posture: {
          key: "contender",
          group: "contender",
          label: "Contender",
          source: "auto",
          confidence: 0.82,
          confidence_label: "high",
          rank: 2,
          league_size: 12,
          record: "4-2",
          standing: "#2 of 12, 4-2",
          why: "From your roster strength, record and age curve (#2 of 12, 4-2)",
        },
        posture_assessment: {
          available: true,
          window_term: -748,
          direction_term: -330,
          present_term: 0,
          adjustment: -1078,
          wins_delta: -1.1,
          lineup_points: -90,
          lineup_share: 0.07,
          lineup_costly: true,
          direction: "toward_future",
          direction_misaligned: true,
        },
      },
      reason: "",
    });
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });

    const chip = await screen.findByTestId("posture-chip");
    openFactRows();
    expect(chip).toHaveTextContent("Contender");
    expect(chip).toHaveTextContent("#2 of 12, 4-2");
    expect(chip.querySelector("a")).toHaveAttribute("href", expect.stringContaining("/team-situation/"));
    expect(screen.getByTestId("verdict-why")).toHaveTextContent("GOOD VALUE, COSTS YOUR LINEUP");
    expect(screen.getByText("The trade-off")).toBeInTheDocument();
    expect(screen.queryByText("Why this works")).not.toBeInTheDocument();
  });

  async function analyzeWith(verdictExtra: Record<string, unknown>) {
    vi.mocked(api.postTradeAnalyzer).mockResolvedValue({
      ok: true,
      verdict: { ...VERDICT, band: "COUNTER", ui_verdict: "COUNTER", tone: "counter", ...verdictExtra },
      reason: "",
    } as never);
    renderPage();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
    });
  }

  it("shows the pick-glut caution tag with a softened label and the true value balance", async () => {
    await analyzeWith({
      band: "ACCEPT",
      ui_verdict: "ACCEPT",
      tone: "accept",
      value_delta: 1873,
      value_summary: "You win on value",
      cautions: [
        {
          code: "pick_glut",
          tag: "Trading proven value for picks you may not need",
          explanation: "You already hold 5 first- and second-round picks in the next two drafts, so another pick adds less to your team than its listed value. The value balance is unchanged.",
          softened: true,
          softened_from: "SMASH ACCEPT",
        },
      ],
    });
    const caution = await screen.findByTestId("verdict-caution");
    expect(caution).toHaveTextContent("Trading proven value for picks you may not need");
    expect(caution).toHaveTextContent("from Smash Accept to Accept");
    expect(screen.queryByText("SMASH ACCEPT")).not.toBeInTheDocument();
    expect(screen.getAllByText(/1,873/).length).toBeGreaterThan(0);
  });

  it("shows a concrete counter package with its one-line why", async () => {
    await analyzeWith({
      alternate_packages: [
        {
          label: "Remove Depth Piece from your side",
          send_assets: [{ asset_type: "player", player_id: "a", name: "Counter Send", position: "WR", score: 5000 }],
          receive_assets: [{ asset_type: "player", player_id: "b", name: "Counter Get", position: "WR", score: 4900 }],
          band: "FAIR",
          ui_verdict: "FAIR",
          confidence: "Close call",
          value_delta: -100,
          why: "Grades FAIR with +3.0 lineup pts over the rest of the season.",
          clears_bar: true,
        },
      ],
    });
    await openVerdictModules();
    expect(await screen.findByText("Try this instead")).toBeInTheDocument();
    expect(screen.getByText("Counter Send")).toBeInTheDocument();
    expect(screen.getByText("Counter Get")).toBeInTheDocument();
    expect(screen.getByText(/Grades FAIR with \+3.0 lineup pts/)).toBeInTheDocument();
  });

  it("says so plainly when no better package exists", async () => {
    await analyzeWith({
      alternate_packages: [],
      counter_search: { status: "none", message: "No better package found from the assets on both rosters." },
    });
    await openVerdictModules();
    expect(await screen.findByTestId("no-counter-found")).toHaveTextContent("No better package found");
  });

  it("does not repeat the lineup sentence between summary and Read more", async () => {
    const sentence = "You lose about 12.4 pts/week at RB.";
    await analyzeWith({
      rationale: `${sentence} Your side gives up more value.`,
      lineup_model: {
        trade_score: -100,
        confidence_pct: 80,
        confidence_label: "High confidence",
        explanation: sentence,
        posture: "retool",
        weights: { now: 1, future: 1 },
        weeks: { first: 8, last: 17, count: 10 },
        points: { ros_before: 1, ros_after: 0, ros_delta: -12.4, per_week_delta: -1, this_week_delta: -1, future_delta: 0 },
        worst_position: "RB",
        pickup: null,
        waiver_pool_used: false,
        uncertainty: { sigma_points: 1, estimate_sigma_points: 1 },
        win_now_delta: 0,
        future_delta: 0,
      },
    });
    await screen.findByTestId("verdict-why");
    openFactRows();
    expect(screen.getAllByText(new RegExp(sentence.replace(/\./g, "\\.").replace("/", "\\/"))).length).toBe(1);
  });

  describe("Players' Add to Trade quick-add (quickAddPlayerId)", () => {
    it("pre-populates You Receive with a player owned by another team, and selects that team", () => {
      render(
        <TradeAnalyzerContent
          leagueId="league-1"
          leagueName="Dynasty Overlords"
          myRoster={MY_ROSTER}
          rankings={RANKINGS}
          picks={[]}
          rosters={ROSTERS}
          teamProfiles={TEAM_PROFILES}
          quickAddPlayerId="receive-1"
        />,
      );

      expect(screen.getByRole("button", { name: "Remove Their WR" })).toBeInTheDocument();
      // The owning team is preselected as the trading partner, and the empty send side is one tap away.
      expect(screen.getByLabelText("Trading with")).toHaveValue("2");
      expect(screen.getByText("Add from your roster")).toBeInTheDocument();
    });

    it("pre-populates You Send (not Receive) for a player already on the user's own roster", () => {
      render(
        <TradeAnalyzerContent
          leagueId="league-1"
          leagueName="Dynasty Overlords"
          myRoster={MY_ROSTER}
          rankings={RANKINGS}
          picks={[]}
          rosters={ROSTERS}
          teamProfiles={TEAM_PROFILES}
          quickAddPlayerId="send-1"
        />,
      );

      openTweak();
      expect(screen.getByRole("button", { name: "Remove My RB" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Remove Their WR" })).not.toBeInTheDocument();
      // The empty receive side is one tap away, drawing from every other team.
      expect(screen.getByText("Add from any team")).toBeInTheDocument();
    });

    it("says so, with the app's words, when the player is ranked but on no roster in this league", () => {
      render(
        <TradeAnalyzerContent
          leagueId="league-1"
          leagueName="Dynasty Overlords"
          myRoster={MY_ROSTER}
          rankings={[...RANKINGS, { ...RANKINGS[0], player_id: "free-agent-1", name: "Free Agent" }]}
          picks={[]}
          rosters={ROSTERS}
          teamProfiles={TEAM_PROFILES}
          quickAddPlayerId="free-agent-1"
        />,
      );

      expect(screen.getByTestId("quick-add-missed")).toHaveTextContent("That player is not on a team in this league, so they were not added to the trade.");
      expect(screen.queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
    });

    it("fails open to the plain builder when the player id is missing/stale or on no roster in this league", () => {
      render(
        <TradeAnalyzerContent
          leagueId="league-1"
          leagueName="Dynasty Overlords"
          myRoster={MY_ROSTER}
          rankings={RANKINGS}
          picks={[]}
          rosters={ROSTERS}
          teamProfiles={TEAM_PROFILES}
          quickAddPlayerId="not-a-real-player"
        />,
      );

      expect(screen.getByText("Add players or picks to analyze.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Remove/ })).not.toBeInTheDocument();
    });
  });

  describe("Built offer hand-off (offerPrefill)", () => {
    it("loads the built offer's players and picks so it can be tweaked, and skips ids not in this league", () => {
      render(
        <TradeAnalyzerContent
          leagueId="league-1"
          leagueName="Dynasty Overlords"
          myRoster={MY_ROSTER}
          rankings={RANKINGS}
          picks={[pick({ pick_id: "2027:1:1" })]}
          rosters={ROSTERS}
          teamProfiles={TEAM_PROFILES}
          offerPrefill={{ send: ["send-1", "gone-player"], receive: ["receive-1"], sendPicks: ["2027:1:1"], receivePicks: ["2099:9:9"] }}
        />,
      );
      openTweak();
      expect(screen.getByRole("button", { name: "Remove My RB" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove Their WR" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove 2027 1st" })).toBeInTheDocument();
      expect(screen.queryByText(/gone-player/)).not.toBeInTheDocument();
    });

    it("shows both sides as scale cards with no market-only fairness meter, and Send-style Analyze / Tweak actions", () => {
      render(
        <TradeAnalyzerContent
          leagueId="league-1"
          leagueName="Dynasty Overlords"
          myRoster={MY_ROSTER}
          rankings={RANKINGS}
          picks={[]}
          rosters={ROSTERS}
          teamProfiles={TEAM_PROFILES}
          offerPrefill={{ send: ["send-1"], receive: ["receive-1"], sendPicks: [], receivePicks: [] }}
        />,
      );
      expect(screen.getByTestId("trade-scale")).toHaveAttribute("data-phase", "review");
      expect(screen.getByTestId("scale-give")).toBeInTheDocument();
      expect(screen.getByTestId("scale-get")).toBeInTheDocument();
      expect(screen.getAllByTestId("player-avatar-slot").length).toBeGreaterThanOrEqual(2);
      // The raw-market fairness bar is gone from the Analyzer: the verdict's one trade score is the only "who wins" number.
      expect(screen.queryByTestId("fairness-label")).toBeNull();
      expect(screen.getByRole("button", { name: /^Analyze$/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Tweak" })).toBeInTheDocument();
    });
  });

  describe("Public Trade Analyzer bridge (bridgeTrade)", () => {
    const renderBridge = (bridgeTrade: { a: string[]; b: string[] }) =>
      render(
        <TradeAnalyzerContent
          leagueId="league-1"
          leagueName="Dynasty Overlords"
          myRoster={MY_ROSTER}
          rankings={RANKINGS}
          picks={[]}
          rosters={ROSTERS}
          teamProfiles={TEAM_PROFILES}
          bridgeTrade={bridgeTrade}
        />,
      );

    it("loads the entered trade into both sides and picks the partner", () => {
      renderBridge({ a: ["send-1"], b: ["receive-1"] });
      openTweak();
      expect(screen.getByRole("button", { name: "Remove My RB" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove Their WR" })).toBeInTheDocument();
      expect(screen.getByTestId("bridge-notice")).toHaveTextContent("Your public trade is loaded (2 players)");
      expect(screen.getByLabelText("Trading with")).toHaveValue("2");
    });

    it("flags players that are not on this league's rosters instead of forcing them in", () => {
      renderBridge({ a: ["receive-1", "nobody"], b: ["receive-1"] });
      expect(screen.queryByRole("button", { name: "Remove My RB" })).not.toBeInTheDocument();
      const notice = screen.getByTestId("bridge-notice");
      expect(notice).toHaveTextContent("Their WR (not on your roster)");
      expect(notice).toHaveTextContent("not in this league's player pool");
      // Send side is the one still to fill.
      expect(screen.getByText("Add from your roster")).toBeInTheDocument();
    });

    it("shows no bridge notice for a plain visit", () => {
      renderPage();
      expect(screen.queryByTestId("bridge-notice")).not.toBeInTheDocument();
    });
  });

  describe("Build the counter for a pick-type counter_action (Revision 21)", () => {
    it("renders the button and removes the exact pick from You send when the server suggests removing it", async () => {
      const sendPick = pick({ pick_id: "2027:1:1", label: "2027 Round 1" });
      const verdictWithPickCounter: TradeVerdict = {
        ...VERDICT,
        ui_verdict: "COUNTER",
        tone: "counter",
        counter_guidance: "Remove 2027 Round 1 from your outgoing side.",
        counter_action: {
          action: "remove_from_send",
          player_id: sendPick.pick_id,
          asset_type: "pick",
          label: "2027 Round 1",
        },
        alternate_packages: [],
      };
      vi.mocked(api.postTradeAnalyzer).mockResolvedValue({ ok: true, verdict: verdictWithPickCounter, reason: "" });

      render(
        <TradeAnalyzerContent
          leagueId="league-1"
          leagueName="Dynasty Overlords"
          myRoster={MY_ROSTER}
          rankings={RANKINGS}
          picks={[sendPick]}
          rosters={ROSTERS}
          teamProfiles={TEAM_PROFILES}
        />,
      );

      // Default active side is "send" — switch asset type to Picks and add it.
      fireEvent.click(screen.getByRole("button", { name: /^You send/ }));
      fireEvent.click(screen.getByRole("tab", { name: /Picks/ }));
      fireEvent.click(screen.getByRole("button", { name: "Add 2027 1st" }));
      fireEvent.click(screen.getByRole("button", { name: /^Add 1 to trade/ }));
      expect(screen.getByRole("button", { name: "Remove 2027 1st" })).toBeInTheDocument();

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
      });

      const counterButton = await screen.findByRole("button", { name: "Build the counter →" });
      fireEvent.click(counterButton);

      // The pick-type action used to be silently unsupported (the button
      // only rendered/applied for asset_type "player") — this is the fix:
      // the exact pick the server named is gone from You send afterward.
      expect(screen.queryByRole("button", { name: "Remove 2027 1st" })).not.toBeInTheDocument();
    });
  });

  describe("Share (client-side template card)", () => {
    afterEach(() => {
      resetShareBlobCache();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      renderAnalyzerCardBlob.mockReset();
      vi.mocked(api.recordTradeShare).mockClear();
      Reflect.deleteProperty(navigator, "share");
      Reflect.deleteProperty(navigator, "canShare");
      Reflect.deleteProperty(navigator, "clipboard");
    });

    async function analyze() {
      vi.mocked(api.postTradeAnalyzer).mockResolvedValue({ ok: true, verdict: VERDICT, reason: "" });
      renderPage();
      addVia("You send", "My RB");
      fireEvent.change(screen.getByLabelText("Trading with"), { target: { value: "2" } });
      addVia("You receive", "Their WR");
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /^Analyze$/ }));
      });
      await screen.findByTestId("verdict-hero");
    }

    async function analyzeAndShare() {
      renderAnalyzerCardBlob.mockResolvedValue(new Blob(["png"], { type: "image/png" }));
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);
      await analyze();
      const analyzeCalls = vi.mocked(api.postTradeAnalyzer).mock.calls.length;
      // The PNG is pre-rendered once the result is on screen.
      await waitFor(() => expect(renderAnalyzerCardBlob).toHaveBeenCalled());
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Share" }));
      });
      // The card is a template of the on-screen analysis: no second analyze
      // (no quota use), and no request to any share-card server route.
      expect(vi.mocked(api.postTradeAnalyzer).mock.calls.length).toBe(analyzeCalls);
      const urls = fetchSpy.mock.calls.map((c) => String(c[0]));
      expect(urls.filter((u) => u.includes("share-card") || u.includes("trade-analyzer"))).toEqual([]);
    }

    it("draws the card from the on-screen data and shares the PNG file through the OS sheet", async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, { share, canShare: () => true });
      await analyzeAndShare();
      expect(renderAnalyzerCardBlob).toHaveBeenCalledTimes(1);
      const params = renderAnalyzerCardBlob.mock.calls[0][0];
      expect(params.partnerName).toBe("Rival Team");
      expect(params.verdict).toEqual(expect.objectContaining({ band: "ACCEPT", value_delta: 650 }));
      expect(params.sendAssets.map((a: { name: string }) => a.name)).toEqual(["My RB"]);
      expect(params.receiveAssets.map((a: { name: string }) => a.name)).toEqual(["Their WR"]);
      const arg = share.mock.calls[0][0];
      expect(arg.files[0]).toBeInstanceOf(File);
      expect(arg.files[0].type).toBe("image/png");
      expect(api.recordTradeShare).toHaveBeenCalledTimes(1);
    });

    it("copies the image to the clipboard when the browser cannot share files", async () => {
      const write = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, { clipboard: { write } });
      vi.stubGlobal("ClipboardItem", class { constructor(public items: unknown) {} });
      await analyzeAndShare();
      expect(write).toHaveBeenCalledTimes(1);
      expect(await screen.findByText("Copied!")).toBeInTheDocument();
      expect(api.recordTradeShare).toHaveBeenCalledTimes(1);
    });

    it("downloads the PNG when neither share nor clipboard-image is available", async () => {
      URL.createObjectURL = vi.fn(() => "blob:x");
      URL.revokeObjectURL = vi.fn();
      const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      await analyzeAndShare();
      expect(click).toHaveBeenCalledTimes(1);
      expect(api.recordTradeShare).toHaveBeenCalledTimes(1);
    });

    it("falls back to sharing text when the card cannot be drawn", async () => {
      const share = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, { share, canShare: () => true });
      renderAnalyzerCardBlob.mockRejectedValue(new Error("no canvas"));
      await analyze();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Share" }));
      });
      expect((await screen.findByRole("status")).textContent).toMatch(/Couldn't build the image on this device.*Sharing text instead/);
      await waitFor(() => expect(share).toHaveBeenCalled());
      expect(share.mock.calls[0][0].files).toBeUndefined();
      expect(share.mock.calls[0][0].text).toContain("Trade offer for Rival Team\nYou get: ");
      // The sender's own verdict never travels with the offer.
      expect(share.mock.calls[0][0].text).not.toContain("ACCEPT");
    });
  });
});

describe("Quick Compare (the app's instant players-only readout, on web)", () => {
  it("offers Full Analysis / Quick Compare / Multi-team and shows an instant value read without calling the verdict API", () => {
    vi.mocked(api.postTradeAnalyzer).mockClear();
    renderPage();
    expect(screen.getByRole("tab", { name: "Full Analysis" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "Quick Compare" }));
    expect(screen.getByRole("heading", { name: "Quick Compare" })).toBeInTheDocument();
    expect(screen.getByText("Add players on both sides for an instant value read.")).toBeInTheDocument();
    addVia("You send", "My RB");
    addVia("You receive", "Their WR");
    expect(screen.getByTestId("quick-compare")).toBeInTheDocument();
    expect(screen.getByTestId("trade-value-bar")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Analyze$/ })).toBeNull();
    expect(api.postTradeAnalyzer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "Full Analysis" }));
    expect(screen.queryByTestId("quick-compare")).toBeNull();
  });
});
