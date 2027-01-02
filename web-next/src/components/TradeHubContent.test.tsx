import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TradeHubContent } from "./TradeHubContent";
import { api } from "@/lib/api";
import type { TradeAsset, TradeHubResponse, TradeIdea } from "@/lib/api";

// Posture popover is what this file asserts; an unanswered account also gets
// beginner-lite help buttons, so pin the account to advanced here.
vi.mock("@/context/ExperienceLevelContext", async () => {
  const actual = await vi.importActual<typeof import("@/context/ExperienceLevelContext")>("@/context/ExperienceLevelContext");
  const { experienceCopy } = await import("@/lib/experienceCopy");
  return {
    ...actual,
    useExperienceCopy: () => experienceCopy("advanced"),
  };
});

// The 3-team ideas section has its own tests; here only its placement matters.
vi.mock("@/components/MultiTeamIdeasSection", () => ({
  MultiTeamIdeasSection: ({ leagueId, lens }: { leagueId: string; lens: string }) => (
    <div data-testid="multi-team-ideas-stub">{`${leagueId}:${lens}`}</div>
  ),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getAllTrades: vi.fn() } };
});

function asset(overrides: Partial<TradeAsset>): TradeAsset {
  return {
    asset_type: "player",
    player_id: "p1",
    name: "Test Player",
    position: "RB",
    team: "SF",
    age: 25,
    score: 2000,
    tier: "starter",
    overall_rating: 88,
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
    trade_gain: 800,
    confidence_label: "High",
    market_realism_label: "Realistic",
    reasoning_tags: ["Need-Based"],
    package: {
      send: [asset({ player_id: "my-rb", name: "My Running Back" })],
      receive: [asset({ player_id: "opp-wr", name: "Opp Wide Receiver", position: "WR" })],
      value_edge: "+800",
      confidence: "High",
    },
    category: "Headline Recommendation",
    value_edge_band: "Favorable",
    impact_tag: "high_impact",
    landed_gm_target_player_ids: [],
    send_score: 1200,
    receive_score: 2000,
    ...overrides,
  };
}

const RESPONSE: TradeHubResponse = {
  ok: true,
  reason: "",
  ideas: [idea({})],
  entitlement: { is_premium: false, approved_count: 1, visible_count: 1, hidden_count: 0, free_limit: 2, ad_bonus_per_unlock: 0, max_ad_unlocks: 0, ad_unlocks_applied: 0 },
  team_strategy: "retool",
};

/** Idea cards are CompactModules: collapsed they show the partner + a summary; open them to reach the package. */
/** The top idea is the hero; "Details" opens its full card in place. */
function openHeroDetails() {
  fireEvent.click(screen.getByRole("button", { name: "Details" }));
}

describe("TradeHubContent For You / All Trades tabs (the app's Trade Hub views)", () => {
  it("labels the page with its age when the API served last-known provider data", () => {
    const stale = new Date(Date.now() - 20 * 60_000).toISOString();
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={{ ...RESPONSE, sleeper_data_as_of: stale }} />);
    expect(screen.getByTestId("freshness-label")).toHaveTextContent(/League data as of 2\dm ago \(may be behind\)/);
  });

  it("opens on For You, loads All Trades on demand, pages with Load more teams and gates free past the cap", async () => {
    const page = (n: number, hasMore: boolean, remainingFree: number) => ({
      ok: true as const,
      ideas: [idea({ partner_team_name: `Team ${n}`, recommendation_id: `r${n}` })],
      has_more: hasMore,
      next_cursor: n,
      total_teams: 12,
      entitlement: { is_premium: false, free_limit: 3, ad_bonus_per_unlock: 0, max_ad_unlocks: 0, ad_unlocks_applied: 0, remaining_free: remainingFree },
    });
    vi.mocked(api.getAllTrades).mockResolvedValueOnce(page(1, true, 2)).mockResolvedValueOnce(page(2, true, 0));
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={RESPONSE} lens="Dynasty" />);
    expect(screen.getByRole("tab", { name: /For you/ })).toHaveAttribute("aria-selected", "true");
    expect(api.getAllTrades).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "All" }));
    await waitFor(() => expect(screen.getByTestId("all-trades")).toBeInTheDocument());
    expect(screen.getByText("Team 1")).toBeInTheDocument();
    expect(screen.queryByTestId("trade-hub-hero")).toBeNull();
    expect(vi.mocked(api.getAllTrades).mock.calls[0][1]).toMatchObject({ strategy: "retool", lens: "Dynasty", cursor: 0, shownCount: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Load more teams" }));
    await waitFor(() => expect(screen.getByText("Team 2")).toBeInTheDocument());
    expect(vi.mocked(api.getAllTrades).mock.calls[1][1]).toMatchObject({ cursor: 1, shownCount: 1 });
    expect(screen.getByTestId("all-trades-gate")).toHaveTextContent("Free shows 3 ideas across All Trades");
    expect(screen.queryByRole("button", { name: "Load more teams" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /For you/ }));
    expect(screen.getByTestId("trade-hub-hero")).toBeInTheDocument();
  });
});

describe("TradeHubContent desktop rows", () => {
  it("keeps the DOM order top idea, ideas, 3-team ideas and puts each in its own desk row", () => {
    const two = { ...RESPONSE, ideas: [idea({ recommendation_id: "a" }), idea({ partner_team_name: "Other GM", recommendation_id: "b" })] };
    render(<TradeHubContent leagueId="123" leagueName="L" data={two} lens="Dynasty" />);
    const desks = Array.from(screen.getByRole("main").querySelectorAll(":scope > .desk"));
    expect(desks).toHaveLength(3);
    expect(desks[0].querySelector(".desk-main [data-testid='trade-hub-hero']")).not.toBeNull();
    expect(desks[1].querySelector(".desk-main .desk-wide")).not.toBeNull();
    expect(desks[2].querySelector(".desk-main [data-testid='multi-team-ideas-stub']")).not.toBeNull();
    const order = Array.from(screen.getByRole("main").querySelectorAll("[data-testid='trade-hub-hero'], .desk-wide, [data-testid='multi-team-ideas-stub']"));
    expect(order.map((el) => el.getAttribute("data-testid") ?? "ideas")).toEqual(["trade-hub-hero", "ideas", "multi-team-ideas-stub"]);
  });
});

describe("TradeHubContent", () => {
  it("shows the 3-team ideas section for the league and lens, but not for imported leagues", () => {
    const { unmount } = render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={RESPONSE} lens="Rebuild" />);
    expect(screen.getByTestId("multi-team-ideas-stub")).toHaveTextContent("123:Rebuild");
    unmount();
    render(<TradeHubContent leagueId="espn:99" leagueName="Imported" data={RESPONSE} />);
    expect(screen.queryByTestId("multi-team-ideas-stub")).toBeNull();
  });

  it("renders the top idea as one trade card: partner, verdict in words, value line, you get first", () => {
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={RESPONSE} />);

    expect(screen.getByRole("heading", { name: "Trade hub" })).toBeInTheDocument();
    const card = screen.getByTestId("trade-idea-card");
    expect(within(card).getByText("Rival GM")).toBeInTheDocument();
    expect(within(card).getByTestId("trade-card-meta")).toHaveTextContent("Rebuilding");
    expect(within(card).getByTestId("trade-card-title")).toHaveTextContent("Good trade for you");
    expect(within(card).getByTestId("trade-card-value")).toHaveTextContent("+800 value for you");
    const sides = within(card).getAllByTestId(/^trade-side-you-/);
    expect(sides.map((n) => n.getAttribute("data-side"))).toEqual(["get", "send"]);
    expect(within(card).getAllByTestId("compact-player-card").length).toBeGreaterThanOrEqual(2);
    // One way to write value: no separate value edge block and no win-by scale on the card itself.
    expect(within(card).queryByText("Value edge")).not.toBeInTheDocument();
    expect(within(card).queryByTestId("fairness-meter")).not.toBeInTheDocument();
    expect(screen.getByText("My Running Back")).toBeInTheDocument();
    expect(screen.getByText("Opp Wide Receiver")).toBeInTheDocument();
    // The card's rows carry the value, not the OVR ring.
    expect(within(card).queryByRole("img", { name: /overall/i })).not.toBeInTheDocument();
  });

  it("shows low confidence as one quiet line on the card and keeps the caution with it", () => {
    const lowConfidence: TradeHubResponse = { ...RESPONSE, ideas: [idea({ confidence_label: "Low" })] };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={lowConfidence} />);
    expect(screen.getByTestId("trade-card-note")).toHaveTextContent("Low confidence");
    expect(screen.getByTestId("trade-card-note")).toHaveTextContent("More dependent on partner preference and market fit.");
    expect(screen.queryByText("Why this works")).not.toBeInTheDocument();
  });

  it("reveals the confidence/realism meters only after Details is opened", () => {
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={RESPONSE} />);

    expect(screen.queryByRole("img", { name: "Confidence: High" })).not.toBeInTheDocument();
    openHeroDetails();
    expect(screen.getByRole("img", { name: "Confidence: High" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Realism: Realistic" })).toBeInTheDocument();
  });

  it("shows the Pro upsell banner when ideas are hidden", () => {
    const gated: TradeHubResponse = {
      ...RESPONSE,
      entitlement: { is_premium: false, approved_count: 5, visible_count: 2, hidden_count: 3, free_limit: 2, ad_bonus_per_unlock: 0, max_ad_unlocks: 0, ad_unlocks_applied: 0 },
    };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={gated} />);

    expect(screen.getByText("3 more trade ideas on this board")).toBeInTheDocument();
  });

  // New-user guidance audit, 2026-10: plain-English posture line replaces the
  // "Fringe Contender strategy" jargon above the first idea.
  it("shows a plain-English posture sentence, not the strategy jargon", () => {
    const data: TradeHubResponse = {
      ...RESPONSE,
      team_strategy: "fringe_contender",
      posture_sentence: "You're in the hunt, so ideas favor players who help soon.",
    };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={data} />);

    // The sentence lives behind the "?" next to the page name, not in its own row.
    expect(screen.queryByText("You're in the hunt, so ideas favor players who help soon.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^About / }));
    expect(screen.getByText("You're in the hunt, so ideas favor players who help soon.")).toBeInTheDocument();
    expect(screen.queryByText(/Fringe Contender/)).not.toBeInTheDocument();
    expect(screen.queryByText(/What does this mean/)).not.toBeInTheDocument();
  });

  it("renders the hold verdict with its why, and labels the ideas below optional", () => {
    const data: TradeHubResponse = {
      ...RESPONSE,
      hold: {
        verdict: "hold",
        reason: "none_clear_bar",
        headline: "Holding is the best move right now.",
        why: [
          { factor: "ideas", text: "None of today's ideas is a clear win for you." },
          { factor: "competition", text: "Your team ranks #2 of 12 for power in this league." },
        ],
        ideas_optional: true,
      },
    };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={data} />);

    expect(screen.getByText("Holding is the best move right now.")).toBeInTheDocument();
    expect(screen.getByText(/ranks #2 of 12/)).toBeInTheDocument();
    expect(screen.getByText("Ideas below are optional.")).toBeInTheDocument();
    expect(screen.getByText("Rival GM")).toBeInTheDocument();
  });

  it("shows the hold card (not just a notice) when the trade deadline has passed", () => {
    const data: TradeHubResponse = {
      ...RESPONSE,
      ideas: [],
      reason: "trade_deadline_passed",
      hold: {
        verdict: "hold",
        reason: "trade_deadline_passed",
        headline: "Trading is closed. Hold.",
        why: [{ factor: "context", text: "Your league's trade deadline was week 11." }],
        ideas_optional: false,
      },
    };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={data} />);

    expect(screen.getByText("Trading is closed. Hold.")).toBeInTheDocument();
    expect(screen.getByText(/deadline was week 11/)).toBeInTheDocument();
    expect(screen.queryByText("Ideas below are optional.")).not.toBeInTheDocument();
  });

  it("shows the roster-not-ready message instead of an empty board when `reason` is set", () => {
    const notReady: TradeHubResponse = { ok: true, reason: "empty_roster", ideas: [], entitlement: null, team_strategy: "" };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={notReady} />);

    expect(screen.getByText(/Your roster in this league looks empty/)).toBeInTheDocument();
  });

  it("shows a no-ideas message when the board is empty for a real reason-less roster", () => {
    const empty: TradeHubResponse = { ok: true, reason: "", ideas: [], entitlement: null, team_strategy: "retool" };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={empty} />);

    expect(screen.getByText(/No trade ideas right now/)).toBeInTheDocument();
  });

  // Recommendation-compliance audit, Check 3 — CTA reachability: a GM Plan/
  // Dashboard trade tile's CTA now carries ?playerId= (the headline idea's
  // receive-side player), and this page must actually surface/highlight
  // the one idea that's about, not just avoid crashing on the param.
  describe("highlightPlayerId (GM Plan deep link)", () => {
    const twoIdeas: TradeHubResponse = {
      ...RESPONSE,
      ideas: [
        idea({ partner_team_name: "Rival GM", package: { ...idea({}).package, receive: [asset({ player_id: "opp-wr", name: "Opp Wide Receiver", position: "WR" })] } }),
        idea({
          partner_team_name: "Other GM",
          rationale: "A completely different idea.",
          package: {
            send: [asset({ player_id: "my-te", name: "My Tight End", position: "TE" })],
            receive: [asset({ player_id: "their-qb", name: "Their Quarterback", position: "QB" })],
            value_edge: "+300",
            confidence: "Medium",
          },
        }),
      ],
    };

    it("leaves every idea collapsed and unmarked without a highlightPlayerId (current/before behavior)", () => {
      const { container } = render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={twoIdeas} />);
      expect(container.querySelector('[data-highlighted="true"]')).toBeNull();
      expect(screen.queryByRole("img", { name: /^Confidence:/ })).not.toBeInTheDocument();
    });

    it("highlights and auto-expands only the idea naming the given player id", () => {
      const { container } = render(
        <TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={twoIdeas} highlightPlayerId="their-qb" />,
      );

      const highlighted = container.querySelectorAll('[data-highlighted="true"]');
      expect(highlighted).toHaveLength(1);
      expect(highlighted[0].textContent).toContain("Other GM");
      // Auto-expanded: its detail block shows without clicking "View details";
      // the non-matching idea stays collapsed.
      expect(screen.getAllByRole("img", { name: /^Confidence:/ })).toHaveLength(1);
    });

    it("matches a send-side (give-away) player id too, not just the receive side", () => {
      const { container } = render(
        <TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={twoIdeas} highlightPlayerId="my-te" />,
      );
      const highlighted = container.querySelectorAll('[data-highlighted="true"]');
      expect(highlighted).toHaveLength(1);
      expect(highlighted[0].textContent).toContain("Other GM");
    });

    it("falls back gracefully (no crash, nothing highlighted) when the playerId matches no idea", () => {
      const { container } = render(
        <TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={twoIdeas} highlightPlayerId="does-not-exist" />,
      );
      expect(container.querySelector('[data-highlighted="true"]')).toBeNull();
      expect(screen.getByText("Rival GM")).toBeInTheDocument();
      expect(screen.getByText("Other GM")).toBeInTheDocument();
    });
  });
});

describe("TradeHubContent trade deadline", () => {
  it("shows the deadline-passed state instead of a board after the trade deadline", () => {
    const passed: TradeHubResponse = { ...RESPONSE, ideas: [], reason: "trade_deadline_passed" };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={passed} />);
    expect(screen.getByText("Trade deadline has passed; trades reopen after the season.")).toBeInTheDocument();
  });
});

describe("TradeHubContent hero", () => {
  const LONG =
    "Their team is rebuilding and needs a young RB. You have WR depth and need a starter at RB, which makes this a fit for both sides and keeps your window open for the next two seasons without giving up a pick.";

  it("shows the whole rationale, never clipped or ellipsized", () => {
    const data: TradeHubResponse = { ...RESPONSE, ideas: [idea({ rationale: LONG })] };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={data} />);
    const why = screen.getByTestId("trade-card-reason");
    expect(why).toHaveTextContent(LONG);
    expect(why.className).not.toMatch(/clamp|truncate/);
    expect(why.textContent).not.toMatch(/\.\.\.|…/);
  });

  it("draws a favourable value line green and an unfavourable one muted gray, never red", () => {
    const { unmount } = render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={RESPONSE} />);
    expect(screen.getByTestId("trade-card-value")).toHaveStyle({ color: "var(--color-success)" });
    unmount();
    const bad: TradeHubResponse = { ...RESPONSE, ideas: [idea({ trade_gain: -400, value_edge_band: "Major Overpay" })] };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={bad} />);
    expect(screen.getByTestId("trade-card-value")).toHaveStyle({ color: "var(--color-text-muted)" });
    expect(screen.getByTestId("trade-card-value")).toHaveTextContent("-400 value for you");
    expect(screen.getByTestId("trade-card-title")).toHaveTextContent("You pay too much");
  });

  it("puts the rest of the ideas under a More ideas heading", () => {
    const two: TradeHubResponse = { ...RESPONSE, ideas: [idea({}), idea({ partner_team_name: "Other GM" })] };
    render(<TradeHubContent leagueId="123" leagueName="Dynasty Overlords" data={two} />);
    expect(screen.getByRole("heading", { name: "More ideas" })).toBeInTheDocument();
    // The hero is the only full card until a row is tapped; the other idea is one row of the list.
    expect(screen.getAllByTestId("trade-idea-card")).toHaveLength(1);
    const rows = screen.getAllByTestId("trade-list-row");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Get Opp Wide Receiver");
    expect(rows[0]).toHaveTextContent("Send My Running Back");
    expect(rows[0]).toHaveTextContent("Other GM");
    expect(screen.getByTestId("trade-list-value")).toHaveTextContent("+800");
    fireEvent.click(within(rows[0]).getByRole("button", { expanded: false }));
    expect(screen.getAllByTestId("trade-idea-card")).toHaveLength(2);
  });
});
