import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { TradeFinderContent } from "./TradeFinderContent";
import { api } from "@/lib/api";
import type {
  DraftPickAsset,
  LineupPlayer,
  MyTeamResponse,
  TradeAsset,
  TradeFinderResponse,
  TradeIdea,
} from "@/lib/api";

/**
 * jsdom/testing-library substitute for live E2E (no Supabase/Sleeper
 * credentials in this environment) — verifies the real behaviors this page
 * adds on top of the shared TradeIdeaCardView (already covered by
 * TradeHubContent.test.tsx): the roster picker renders every roster player,
 * selecting one enables the Find button, searching calls
 * api.getTradeFinderIdeas with exactly the selected player_ids, and results
 * render via the same card Trade Hub uses.
 */

const proState: { value: boolean | null } = { value: null };
vi.mock("@/lib/useIsPro", () => ({ useIsPro: () => proState.value }));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getTradeFinderIdeas: vi.fn(),
      getTeamStance: vi.fn(),
      getLeagueDraftPicks: vi.fn(),
    },
  };
});

function lineupPlayer(overrides: Partial<LineupPlayer>): LineupPlayer {
  return {
    player_id: "p1",
    name: "My Running Back",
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
    opportunity_label: null,
    overall_rating: 88,
    ...overrides,
  };
}

function asset(overrides: Partial<TradeAsset>): TradeAsset {
  return {
    asset_type: "player",
    player_id: "opp-wr",
    name: "Opp Wide Receiver",
    position: "WR",
    team: "KC",
    age: 24,
    score: 1800,
    tier: "starter",
    overall_rating: 82,
    ...overrides,
  };
}

function idea(overrides: Partial<TradeIdea>): TradeIdea {
  return {
    partner_team_name: "Rival GM",
    partner_team_avatar_url: null,
    partner_team_archetype_label: "Rebuilding",
    partner_trade_tendency: "Neutral",
    rationale: "Clear value upgrade at a position of need.",
    trade_gain: 400,
    confidence_label: "High",
    market_realism_label: "Realistic",
    reasoning_tags: ["Need-Based"],
    package: {
      send: [asset({ asset_type: "player", player_id: "p1", name: "My Running Back", position: "RB" })],
      receive: [asset({})],
      value_edge: "+400",
      confidence: "High",
    },
    category: "",
    value_edge_band: "Favorable",
    impact_tag: "",
    landed_gm_target_player_ids: [],
    send_score: 1600,
    receive_score: 1800,
    ...overrides,
  };
}

function pick(overrides: Partial<DraftPickAsset>): DraftPickAsset {
  return {
    pick_id: "2027:1:1",
    label: "2027 Round 1",
    score: 4000,
    season: 2027,
    round: 1,
    original_roster_id: "1",
    owner_roster_id: "1",
    original_team_name: "Me",
    owner_team_name: "Me",
    pick_tier: "Mid 1st",
    projected_pick_range: "Mid 1st",
    ...overrides,
  };
}

function myTeam(overrides: Partial<MyTeamResponse>): MyTeamResponse {
  return {
    ok: true,
    starters: [lineupPlayer({})],
    bench: [lineupPlayer({ player_id: "p2", name: "Bench Guy", score: 500, overall_rating: 60 })],
    reason: "",
    ...overrides,
  };
}

/** Idea cards are CompactModules: collapsed they show the partner + a summary; open them to reach the package. */
function openIdeaCards() {
  for (const row of screen.getAllByTestId("trade-list-row")) {
    const header = row.querySelector("button[aria-expanded=false]");
    if (header) fireEvent.click(header);
  }
}

describe("TradeFinderContent", () => {
  beforeEach(() => {
    proState.value = null;
    // No Team Situation declared, by default — the same "retool" behavior
    // every test below already expects. The dedicated test further down
    // overrides this to assert a declared stance's real strategy flows
    // through to the search call instead.
    vi.mocked(api.getTeamStance).mockResolvedValue({ ok: true, stance: "" });
    vi.mocked(api.getLeagueDraftPicks).mockResolvedValue({ ok: true, picks: [], reason: "" });
  });

  it("renders every roster player (starters + bench) in the picker", () => {
    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);

    expect(screen.getByText("My Running Back")).toBeInTheDocument();
    expect(screen.getByText("Bench Guy")).toBeInTheDocument();
  });

  it("disables Find Realistic Trades until a player is selected", () => {
    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);

    const button = screen.getByRole("button", { name: /Find Realistic Trades/ });
    expect(button).toBeDisabled();

    fireEvent.click(screen.getByText("My Running Back"));
    expect(button).not.toBeDisabled();
  });

  it("searches with exactly the selected player_ids and renders results via the shared trade-idea card", async () => {
    const response: TradeFinderResponse = { ok: true, ideas: [idea({})], reason: "", is_premium: true, upsell: null };
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);

    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(api.getTradeFinderIdeas).toHaveBeenCalledWith("123", ["p1"], "retool", "Dynasty", { pickIds: [], returnPicks: false, returnPlayers: false });
    expect(screen.getByText("Rival GM")).toBeInTheDocument();
    // Results are one list of rows; a tap opens the shared trade card in place.
    const row = screen.getByTestId("trade-list-row");
    expect(row).toHaveTextContent("Get Opp Wide Receiver");
    expect(screen.queryByTestId("trade-idea-card")).not.toBeInTheDocument();
    openIdeaCards();
    expect(screen.getByTestId("trade-card-title")).toHaveTextContent("Good trade for you");
    expect(screen.getAllByText("Opp Wide Receiver").length).toBeGreaterThan(0);
  });

  it("searches under the caller's declared Team Situation strategy, not a hardcoded default", async () => {
    // Recommendation-compliance audit finding: this used to always search
    // under "retool" regardless of what the user declared in Team
    // Situation. A declared "Competing" stance maps (team_stance.
    // team_strategy_for_stance) to the real engine key "contender" —
    // GET .../team-stance already returns that mapped value as `strategy`.
    vi.mocked(api.getTeamStance).mockResolvedValue({ ok: true, stance: "competing", strategy: "contender" });
    const response: TradeFinderResponse = { ok: true, ideas: [idea({})], reason: "", is_premium: true, upsell: null };
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);
    // Flush the mount-time GET .../team-stance fetch before interacting,
    // so `strategy` has already updated from its "retool" default.
    await act(async () => {});

    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(api.getTradeFinderIdeas).toHaveBeenCalledWith("123", ["p1"], "contender", "Dynasty", { pickIds: [], returnPicks: false, returnPlayers: false });
  });

  it("lists only the caller's own picks and searches with a picks-only selection plus Picks back", async () => {
    vi.mocked(api.getLeagueDraftPicks).mockResolvedValue({
      ok: true,
      reason: "",
      picks: [
        pick({ pick_id: "2027:1:1", label: "2027 Round 1", owner_roster_id: "1", round: 1 }),
        pick({ pick_id: "2027:2:4", label: "2027 Round 2 (Other Team)", owner_roster_id: "1", round: 2 }),
        pick({ pick_id: "2027:1:2", label: "2027 Round 1 Rival", owner_roster_id: "2", round: 1 }),
      ],
    });
    const pickIdea = idea({
      package: {
        send: [asset({ asset_type: "pick", player_id: undefined, label: "2027 Round 1", round: "1" })],
        receive: [asset({})],
        value_edge: "+100",
        confidence: "High",
      },
    });
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue({
      ok: true,
      ideas: [pickIdea],
      reason: "",
      is_premium: true,
      upsell: null,
    });

    render(
      <TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({ roster_id: "1" })} />,
    );
    await act(async () => {});

    expect(api.getLeagueDraftPicks).toHaveBeenCalledWith("123", "Dynasty");
    expect(screen.getByText("2027 Round 2 (Other Team)")).toBeInTheDocument();
    expect(screen.queryByText("2027 Round 1 Rival")).not.toBeInTheDocument();

    const button = screen.getByRole("button", { name: /Find Realistic Trades/ });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByText("2027 Round 1"));
    expect(button).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /What you want back/ }));
    fireEvent.click(screen.getByRole("tab", { name: "Picks back" }));

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(api.getTradeFinderIdeas).toHaveBeenCalledWith("123", [], "retool", "Dynasty", {
      pickIds: ["2027:1:1"],
      returnPicks: true,
      returnPlayers: false,
    });
    expect(screen.getByText("Rival GM")).toBeInTheDocument();
  });

  it("caps the pick selection at the server's per-search limit", async () => {
    vi.mocked(api.getLeagueDraftPicks).mockResolvedValue({
      ok: true,
      reason: "",
      picks: [1, 2, 3, 4, 5].map((n) =>
        pick({ pick_id: `202${n}:1:1`, label: `Pick ${n}`, season: 2020 + n, owner_roster_id: "1" }),
      ),
    });

    render(
      <TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({ roster_id: "1" })} />,
    );
    await act(async () => {});

    // Picks are grouped under year tabs: switch to each year, then select.
    for (const n of [1, 2, 3, 4]) {
      fireEvent.click(screen.getByRole("tab", { name: `202${n} (1)` }));
      fireEvent.click(screen.getByText(`Pick ${n}`));
    }
    fireEvent.click(screen.getByRole("tab", { name: "2025 (1)" }));
    const fifth = screen.getByText("Pick 5").closest("button");
    expect(fifth).toBeDisabled();
    expect(screen.getByRole("button", { name: /Find Realistic Trades \(4\)/ })).toBeInTheDocument();
  });

  it("shows a no-results message when the search returns an empty idea list", async () => {
    const response: TradeFinderResponse = { ok: true, ideas: [], reason: "", is_premium: true, upsell: null };
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);

    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(screen.getByText(/No realistic trades found for this selection/)).toBeInTheDocument();
  });

  it("explains a dead end and shows labelled stretch options instead of a bare empty state", async () => {
    const response: TradeFinderResponse = {
      ok: true,
      ideas: [],
      reason: "",
      is_premium: true,
      upsell: null,
      search: {
        status: "closest",
        found: 0,
        closest: 1,
        headline: "9 packages near that value were dropped because the other team has no roster reason to want them.",
        selection: { labels: ["2029 Round 4"], value: 600 },
        reasons: [
          { code: "partner_fit", count: 9, text: "9 packages near that value were dropped because the other team has no roster reason to want them." },
          { code: "roster_full", count: 0, text: "Your roster is full, so any deal that adds a player means dropping one." },
        ],
      },
      closest: [
        {
          ...idea({ partner_team_name: "Near Miss GM", trade_gain: -50, value_edge_band: "Fair" }),
          finder_note: {
            stage: "value_band",
            label: "Stretch",
            reason: "You would need to add about 600 more value to reach this.",
            value_gap: 600,
          },
        },
      ],
    };
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);
    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(screen.getByText(/No realistic trades found for this selection/)).toBeInTheDocument();
    expect(screen.getAllByText(/no roster reason to want them/)).toHaveLength(1);
    expect(screen.getByText(/Your roster is full/)).toBeInTheDocument();
    expect(screen.getByText("Closest options (stretch)")).toBeInTheDocument();
    expect(screen.getByText("Stretch")).toBeInTheDocument();
    expect(screen.getByText(/add about 600 more value/)).toBeInTheDocument();
    expect(screen.getByText("Near Miss GM")).toBeInTheDocument();
  });

  it("says what every result contains, labels a pick we added, and lists an overpay as a stretch (not found)", async () => {
    const response: TradeFinderResponse = {
      ok: true,
      ideas: [
        {
          ...idea({ partner_team_name: "Added Pick GM" }),
          finder_note: {
            stage: "we_added",
            label: "We added",
            reason: "We added 2028 Round 3 from your picks to make this work; you did not select it.",
            added: ["2028 Round 3"],
          },
        },
      ],
      closest: [
        {
          ...idea({ partner_team_name: "Overpay GM", trade_gain: -600 }),
          finder_note: { stage: "overpay", label: "Overpay", reason: "You would overpay: the balance is -600 for you." },
        },
      ],
      reason: "",
      is_premium: true,
      upsell: null,
      search: {
        status: "found",
        found: 1,
        closest: 1,
        headline: "Every package below includes both My Running Back and 2027 Round 1. 1 of them include a pick we added.",
      },
    };
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);
    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(screen.getByTestId("trade-finder-summary")).toHaveTextContent(/Every package below includes both My Running Back/);
    expect(screen.getByText("We added")).toBeInTheDocument();
    expect(screen.getByText(/We added 2028 Round 3/)).toBeInTheDocument();
    expect(screen.getByText("Overpay")).toBeInTheDocument();
    expect(screen.getByText("Closest options (stretch)")).toBeInTheDocument();
    expect(screen.getByText("Overpay GM")).toBeInTheDocument();
    expect(screen.queryByTestId("trade-finder-no-results")).not.toBeInTheDocument();
  });

  it("when the selection cannot be included, says which asset and why, and labels alternatives as not including it", async () => {
    const response: TradeFinderResponse = {
      ok: true,
      ideas: [],
      reason: "",
      is_premium: true,
      upsell: null,
      search: {
        status: "selected_assets_blocked",
        found: 0,
        closest: 1,
        reason: "selected_assets_blocked: My Running Back because 40 packages grade as a loss for you",
        headline: "We could not build a realistic trade that includes both My Running Back and 2027 Round 1.",
        blocked: [{ asset: "My Running Back", code: "analyzer", reason: "40 packages grade as a loss for you" }],
        reasons: [],
      },
      closest: [
        {
          ...idea({ partner_team_name: "Without GM" }),
          finder_note: {
            stage: "excludes_selection",
            label: "Without My Running Back",
            reason: "This does NOT include My Running Back, which you selected.",
            missing: ["My Running Back"],
          },
        },
      ],
    };
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);
    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(screen.getByText(/couldn't build a trade with everything you selected/)).toBeInTheDocument();
    expect(screen.getByText(/could not build a realistic trade that includes both/)).toBeInTheDocument();
    expect(screen.getByText("Without My Running Back")).toBeInTheDocument();
    expect(screen.getByText(/does NOT include My Running Back/)).toBeInTheDocument();
  });

  it("reports a failed search as a problem with a retry, not as zero trades", async () => {
    const response: TradeFinderResponse = {
      ok: true,
      ideas: [],
      reason: "",
      is_premium: true,
      upsell: null,
      closest: [],
      search: { status: "error", found: 0, closest: 0, headline: "The search hit a problem on our side." },
    };
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);
    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(screen.queryByText(/No realistic trades found/)).not.toBeInTheDocument();
    expect(screen.getByText("The trade search didn't finish")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });
    expect(api.getTradeFinderIdeas).toHaveBeenCalledTimes(2);
  });

  it("shows the premium upsell instead of the builder once a Free caller searches", async () => {
    const response: TradeFinderResponse = {
      ok: true,
      ideas: [],
      reason: "",
      is_premium: false,
      upsell: { title: "Build and search for a trade", body: "Upgrade to Pro to unlock it." },
    };
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);

    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(screen.getByText("Build and search for a trade")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Find Realistic Trades/ })).not.toBeInTheDocument();
  });

  it("does not show the upsell when a response omits is_premium (same rule as the app)", async () => {
    const response = { ok: true, ideas: [], reason: "no_players_selected", upsell: null } as unknown as TradeFinderResponse;
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue(response);

    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);

    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });

    expect(screen.queryByText("Build and search for a trade")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Find Realistic Trades/ })).toBeInTheDocument();
  });

  describe("Find trades deep link (initialPlayerId)", () => {
    it("pre-selects a roster player and runs the search once, under the declared strategy", async () => {
      vi.mocked(api.getTeamStance).mockResolvedValue({ ok: true, stance: "competing", strategy: "contender" });
      vi.mocked(api.getTradeFinderIdeas).mockClear();
      vi.mocked(api.getTradeFinderIdeas).mockResolvedValue({ ok: true, ideas: [idea({})], reason: "", is_premium: true, upsell: null });

      render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} initialPlayerId="p2" />);
      await act(async () => {});

      expect(api.getTradeFinderIdeas).toHaveBeenCalledTimes(1);
      expect(api.getTradeFinderIdeas).toHaveBeenCalledWith("123", ["p2"], "contender", "Dynasty", { pickIds: [], returnPicks: false, returnPlayers: false });
      expect(screen.getByText("Bench Guy").closest("button")).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText("Rival GM")).toBeInTheDocument();
    });

    it("keeps the link's search when the answer takes longer than the team direction to settle on screen", async () => {
      vi.mocked(api.getTeamStance).mockResolvedValue({ ok: true, stance: "competing", strategy: "contender" });
      let answer: (value: Awaited<ReturnType<typeof api.getTradeFinderIdeas>>) => void = () => undefined;
      vi.mocked(api.getTradeFinderIdeas).mockImplementation(() => new Promise((resolve) => { answer = resolve; }));

      render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} initialPlayerId="p2" />);
      await act(async () => {});
      await act(async () => answer({ ok: true, ideas: [idea({})], reason: "", is_premium: true, upsell: null }));

      expect(screen.getByText("Rival GM")).toBeInTheDocument();
    });

    it("shows the Pro upsell for a Free caller, same as a manual search", async () => {
      vi.mocked(api.getTradeFinderIdeas).mockResolvedValue({
        ok: true,
        ideas: [],
        reason: "",
        is_premium: false,
        upsell: { title: "Build and search for a trade", body: "Upgrade to Pro to unlock it." },
      });

      render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} initialPlayerId="p1" />);
      await act(async () => {});

      expect(screen.getByText("Build and search for a trade")).toBeInTheDocument();
    });

    it("ignores a player who isn't on this roster", async () => {
      vi.mocked(api.getTradeFinderIdeas).mockClear();

      render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} initialPlayerId="someone-else" />);
      await act(async () => {});

      expect(api.getTradeFinderIdeas).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: /Find Realistic Trades/ })).toBeDisabled();
    });
  });

  it("shows the roster-not-ready message instead of a picker when `reason` is set", () => {
    render(
      <TradeFinderContent
        leagueId="123"
        leagueName="Dynasty Overlords"
        myTeam={myTeam({ starters: [], bench: [], reason: "empty_roster" })}
      />,
    );

    expect(screen.getByText(/Your roster in this league looks empty/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Find Realistic Trades/ })).not.toBeInTheDocument();
  });
});

describe("TradeFinderContent trade deadline", () => {
  it("shows the deadline-passed state up front once the league's deadline has passed", () => {
    vi.mocked(api.getTeamStance).mockResolvedValue({ ok: true, stance: "" });
    vi.mocked(api.getLeagueDraftPicks).mockResolvedValue({ ok: true, picks: [], reason: "" });
    render(
      <TradeFinderContent
        leagueId="123"
        leagueName="Dynasty Overlords"
        myTeam={myTeam({
          trade_window: {
            trade_deadline_week: 11,
            current_week: 12,
            trade_deadline_passed: true,
            message: "Trade deadline has passed; trades reopen after the season.",
          },
        })}
      />,
    );
    expect(screen.getByText("Trade deadline has passed; trades reopen after the season.")).toBeInTheDocument();
    expect(screen.queryByText(/Find Realistic Trades/)).not.toBeInTheDocument();
  });

  it("shows the Pro upsell up front for a confirmed Free account, before any package is built or searched", () => {
    proState.value = false;
    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);
    expect(screen.getByText("Build and search for a trade")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Find Realistic Trades/ })).not.toBeInTheDocument();
    expect(api.getTradeFinderIdeas).not.toHaveBeenCalled();
  });
});

describe("TradeFinderContent: an answer belongs to the search it was asked for", () => {
  beforeEach(() => {
    proState.value = null;
    vi.mocked(api.getTeamStance).mockResolvedValue({ ok: true, stance: "" });
    vi.mocked(api.getLeagueDraftPicks).mockResolvedValue({ ok: true, picks: [], reason: "" });
  });

  it("a slow answer for a selection the person has since changed is never shown", async () => {
    let resolveFirst!: (r: TradeFinderResponse) => void;
    vi.mocked(api.getTradeFinderIdeas).mockReturnValueOnce(new Promise((res) => { resolveFirst = res; }));
    render(<TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} />);
    await act(async () => {});
    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });
    // The selection changes while the first search is still out.
    fireEvent.click(screen.getByText("Bench Guy"));
    await act(async () => {
      resolveFirst({ ok: true, ideas: [idea({})], reason: "", is_premium: true, upsell: null });
    });
    expect(screen.queryByText("Rival GM")).not.toBeInTheDocument();
  });

  it("a new lens drops ideas that were scored under the old one", async () => {
    vi.mocked(api.getTradeFinderIdeas).mockResolvedValue({ ok: true, ideas: [idea({})], reason: "", is_premium: true, upsell: null });
    const view = (lens: string) => <TradeFinderContent leagueId="123" leagueName="Dynasty Overlords" myTeam={myTeam({})} lens={lens} />;
    const { rerender } = render(view("Dynasty"));
    await act(async () => {});
    fireEvent.click(screen.getByText("My Running Back"));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Find Realistic Trades/ }));
    });
    expect(screen.getByText("Rival GM")).toBeInTheDocument();
    rerender(view("Non-Dynasty"));
    expect(screen.queryByText("Rival GM")).not.toBeInTheDocument();
    // The selection (by id) is still there.
    expect(screen.getByRole("button", { name: /Find Realistic Trades/ })).not.toBeDisabled();
  });
});
