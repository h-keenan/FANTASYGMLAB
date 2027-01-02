import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { LiveDraftContent } from "./LiveDraftContent";
import type {
  LiveDraftDiscoveryResponse,
  LiveDraftRecommendation,
  LiveDraftStateResponse,
} from "@/lib/api";

function recommendation(overrides: Partial<LiveDraftRecommendation>): LiveDraftRecommendation {
  return {
    player_id: "p1",
    name: "Star Wideout",
    position: "WR",
    team: "KC",
    age: 24,
    tier: "Elite",
    league_adjusted_draft_score: 105.4,
    overall_rating: 92,
    recommendation_role: "Recommended pick",
    recommendation_reason: "Highest remaining league-adjusted score.",
    position_need_impact: "Fills WR need",
    immediate_roster_impact: "Improves a thin WR room immediately.",
    confidence: "High",
    adp_delta: 1.5,
    ...overrides,
  };
}

const DISCOVERY_NO_DRAFTS: LiveDraftDiscoveryResponse = {
  ok: true,
  error: "",
  drafts: [],
  active_draft_id: "",
  is_premium: true,
  upsell: null,
};

const DISCOVERY_ONE_LIVE: LiveDraftDiscoveryResponse = {
  ok: true,
  error: "",
  drafts: [{ draft_id: "draft-1", season: "2026", status: "drafting", rounds: 15, name: "Startup Draft" }],
  active_draft_id: "draft-1",
  is_premium: true,
  upsell: null,
};

const DISCOVERY_TWO_LIVE: LiveDraftDiscoveryResponse = {
  ok: true,
  error: "",
  drafts: [
    { draft_id: "draft-1", season: "2026", status: "drafting", rounds: 15, name: "Startup Draft" },
    { draft_id: "draft-2", season: "2026", status: "paused", rounds: 4, name: "Rookie Draft" },
  ],
  active_draft_id: "draft-1",
  is_premium: true,
  upsell: null,
};

const STATE: LiveDraftStateResponse = {
  ok: true,
  reason: "",
  is_premium: true,
  upsell: null,
  pick_data_stale: false,
  status: "drafting",
  rounds: 15,
  teams: 12,
  picks_made: 3,
  current_pick: 4,
  current_round: 1,
  current_team_name: "My Dynasty",
  current_manager_name: "GM One",
  my_slot: 4,
  is_my_pick: true,
  picks_until_mine: 0,
  my_upcoming_picks: [4, 21],
  positional_run: "WR 2 | RB 1",
  last_updated: "2026-10-15 18:00:00 UTC",
  score_label: "Dynasty Score",
  league_settings: { qb_format: "1QB", scoring_format: "PPR", league_format: "Dynasty" },
  recommendations: [recommendation({}), recommendation({ player_id: "p2", name: "Backup Runner", recommendation_role: "Alternative" })],
  pick_rows: [
    {
      pick_no: 1,
      round: 1,
      round_pick: "1.01",
      player_id: "p9",
      player_name: "Already Drafted",
      position: "RB",
      team: "NYJ",
      fantasy_team: "Rival Squad",
      is_mine: false,
    },
  ],
  rankings: [
    {
      player_id: "p1",
      name: "Star Wideout",
      position: "WR",
      team: "KC",
      age: 24,
      tier: "Elite",
      is_rookie: false,
      overall_rank: 1,
      position_rank: 1,
      canonical_overall_rank: 1,
      canonical_position_rank: 1,
      rank_scoring_format: "",
      rank_unavailable_reason: "",
      base_value: 100,
      format_adjustment: 2,
      scarcity_score: 1.5,
      roster_fit_score: 1,
      age_strategy_adjustment: 0.5,
      availability_adjustment: 0.4,
      league_adjusted_draft_score: 105.4,
      overall_rating: 92,
      movement: 3,
      recommendation_label: "Best Available",
      recommendation_reason: "",
    },
  ],
  team_rankings: [
    {
      roster_id: 4,
      team_name: "My Dynasty",
      is_mine: true,
      team_rank: 1,
      movement: 0,
      trend_label: "Best Team",
      live_team_score: 94,
      roster_count: 9,
      pick_count: 3,
      positions: "WR 2 · RB 1",
      top_player: "Star Wideout",
      starter_value: 700,
      total_value: 900,
    },
  ],
};

/** The draft sections are CompactModules; open the collapsed ones to assert on their bodies. */
function expandAll() {
  for (const b of document.querySelectorAll('button[aria-expanded="false"][aria-label$=". Expand"]')) fireEvent.click(b);
}


describe("LiveDraftContent", () => {
  it("shows the Pro upsell instead of the empty-drafts message for a Free caller", () => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={{ ...DISCOVERY_NO_DRAFTS, is_premium: false, upsell: null }}
        selectedDraftId=""
        onSelectDraft={vi.fn()}
        state={null}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );

    expect(screen.getByText("Draft with real-time recommendations")).toBeInTheDocument();
    expect(screen.queryByText("No Sleeper drafts were found for this league yet.")).not.toBeInTheDocument();
  });

  it("shows the Pro upsell even when a live draft actually exists for a Free caller", () => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={{ ...DISCOVERY_ONE_LIVE, is_premium: false, upsell: { title: "Custom title", body: "Custom body" } }}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={null}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );

    expect(screen.getByText("Custom title")).toBeInTheDocument();
    expect(screen.getByText("Custom body")).toBeInTheDocument();
  });

  it("shows the empty state when the league has no Sleeper drafts", () => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_NO_DRAFTS}
        selectedDraftId=""
        onSelectDraft={vi.fn()}
        state={null}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );

    expect(screen.getByText("No Sleeper drafts were found for this league yet.")).toBeInTheDocument();
  });

  it("shows a loading message while the first snapshot is still in flight", () => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={null}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );

    expect(screen.getByRole("status", { name: "Loading the live draft board" })).toBeInTheDocument();
  });

  it("renders on-the-clock status, the primary recommendation, rankings, team board, and pick board", () => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={STATE}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );
    expandAll();

    expect(screen.getAllByText("Pick 4 · Round 1").length).toBeGreaterThan(0);
    expect(screen.getAllByText("On the clock").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Star Wideout").length).toBeGreaterThan(0);
    expect(screen.getByText("Backup Runner")).toBeInTheDocument();
    expect(screen.getByText("Also consider")).toBeInTheDocument();
    expect(screen.getByTestId("draft-movement")).toHaveTextContent("\u25B2+3");
    expect(screen.getByText("My Dynasty (You)")).toBeInTheDocument();
    expect(screen.getByText("Already Drafted")).toBeInTheDocument();
  });

  it("Auto draft in a Sleeper room only previews the pick and says it is read-only, and switches mode", () => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={STATE}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );
    expandAll();
    const preview = screen.getByTestId("live-auto-draft");
    expect(preview).toHaveTextContent("Sleeper drafts are read-only");
    expect(preview).toHaveTextContent("Make this pick in Sleeper.");
    expect(preview).toHaveTextContent("Star Wideout");
    expect(screen.queryByRole("switch", { name: "Auto draft" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Best for my team" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Best value" }));
    expect(screen.getByRole("tab", { name: "Best value" })).toHaveAttribute("aria-selected", "true");
  });

  it("shows the draft context summary and why-notes on the primary pick", () => {
    const withContext: LiveDraftStateResponse = {
      ...STATE,
      draft_context: { parts: ["Rebuilding", "need TE", "RB aging"], lines: ["Rebuilding: from your declared stance, so the board leans younger"] },
      recommendations: [recommendation({ context_notes: ["Fills a true TE need", "Your RB room is aging (3 of 4 past their prime)"] }), ...STATE.recommendations.slice(1)],
    };
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={withContext}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );
    expandAll();
    expect(screen.getByText(/Rebuilding: from your declared stance/)).toBeInTheDocument();
    expect(screen.getByTestId("rec-context-notes")).toHaveTextContent("Fills a true TE need");
  });

  // coridian_: "another redirect to the classic website to view the full
  // live draft" — this breakdown used to only exist on the classic
  // Streamlit page; tapping the score now reveals it in place instead.
  it("reveals the score breakdown on tap, hidden before", () => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={STATE}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );
    expandAll();

    expect(screen.queryByText(/Scarcity/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Score breakdown" }));
    expect(screen.getByText(/Scarcity/)).toBeInTheDocument();
    expect(screen.getByText(/Fit/)).toBeInTheDocument();
  });

  const renderState = (state: LiveDraftStateResponse) => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={state}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );
    expandAll();
  };

  it("shows value / riser chips on a ranking row and the consensus rank, sample size and Est. SF gap on expand", () => {
    const row = { ...STATE.rankings[0], adp: 4.2, adp_verdict: "value", adp_trend: -3.2, adp_drafts: 40, adp_est_sf_delta: -2.5, canonical_overall_rank: 12, canonical_position_rank: 5 };
    renderState({ ...STATE, rankings: [row] });
    const face = screen.getAllByTestId("adp-face-signals").find((el) => el.querySelector("[data-testid='adp-verdict']"))!;
    expect(face.querySelector("[data-testid='adp-verdict']")).toHaveTextContent("Value");
    expect(face.querySelector("[data-testid='adp-riser']")).toHaveAttribute("data-delta", "up");
    expect(screen.queryByTestId("adp-canonical")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Score breakdown" }));
    expect(screen.getByTestId("adp-canonical")).toHaveTextContent("Consensus #12 · WR5");
    expect(screen.getByTestId("adp-drafts")).toHaveTextContent("40 drafts");
    expect(screen.getByTestId("adp-est-sf-delta")).toHaveAttribute("data-delta", "down");
  });

  it("draws no ADP movement when the row has none", () => {
    renderState(STATE);
    expect(screen.queryByTestId("adp-verdict")).toBeNull();
    expect(screen.queryByTestId("adp-riser")).toBeNull();
  });

  it("marks a faller amber and a reach", () => {
    renderState({ ...STATE, rankings: [{ ...STATE.rankings[0], adp_verdict: "reach", adp_trend: 2.4 }] });
    expect(screen.getByTestId("adp-verdict")).toHaveTextContent("Reach");
    expect(screen.getByTestId("adp-riser")).toHaveAttribute("data-delta", "down");
  });

  it("shows the draft's facts with your slot on one line", () => {
    renderState(STATE);
    expect(screen.getByTestId("live-draft-facts")).toHaveTextContent("Drafting · 3 picks logged · 15 rounds · 12 teams · PPR · 1QB · Dynasty · Dynasty Score · You pick 4th");
  });

  it("leaves your slot out of the facts when it is not known", () => {
    renderState({ ...STATE, my_slot: 0 });
    expect(screen.getByTestId("live-draft-facts")).not.toHaveTextContent("You pick");
  });

  it("opens a team row to its top player's face and starter / total value; hides both without them", () => {
    renderState({ ...STATE, team_rankings: [{ ...STATE.team_rankings[0], top_player_id: "p1" }] });
    expect(screen.queryByTestId("team-row-detail")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /show roster value/i }));
    expect(screen.getByTestId("team-top-player")).toHaveTextContent("Star Wideout");
    expect(screen.getByTestId("team-value-line")).toHaveTextContent("Starters 700 · Total 900");
    expect(screen.getAllByTestId("player-avatar-slot").length).toBeGreaterThan(0);
  });

  it("is a plain team row when no top player id and no values come back", () => {
    renderState({ ...STATE, team_rankings: [{ ...STATE.team_rankings[0], top_player: "No players yet", starter_value: null as never, total_value: null as never }] });
    expect(screen.queryByRole("button", { name: /show roster value/i })).toBeNull();
  });

  it("offers a draft selector only when more than one live/paused draft exists", () => {
    const { rerender } = render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={STATE}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );
    expandAll();
    expect(screen.getByRole("tablist", { name: "Position filter" })).toBeInTheDocument(); // the rankings position control only
    expect(screen.queryByRole("combobox", { name: "Draft" })).not.toBeInTheDocument();

    const onSelectDraft = vi.fn();
    rerender(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_TWO_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={onSelectDraft}
        state={STATE}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );
    expandAll();
    expect(screen.getAllByRole("combobox").length).toBe(1); // the Draft select; position is a tablist now
    fireEvent.change(screen.getByRole("combobox", { name: "Draft" }), { target: { value: "draft-2" } });
    expect(onSelectDraft).toHaveBeenCalledWith("draft-2");
  });

  it("calls onRefresh when Refresh Draft is clicked", () => {
    const onRefresh = vi.fn();
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={STATE}
        stateError={null}
        onRefresh={onRefresh}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh Draft" }));
    expect(onRefresh).toHaveBeenCalled();
  });

  it("shows the draft-complete banner and stops implying active polling copy", () => {
    render(
      <LiveDraftContent
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        discovery={DISCOVERY_ONE_LIVE}
        selectedDraftId="draft-1"
        onSelectDraft={vi.fn()}
        state={{ ...STATE, status: "complete" }}
        stateError={null}
        onRefresh={vi.fn()}
      />,
    );
    expect(screen.getByText("Draft complete. Live polling is paused.")).toBeInTheDocument();
  });
});
