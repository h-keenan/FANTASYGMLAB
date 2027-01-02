import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerQuickView } from "./PlayerQuickView";
import type { PlayerQuickViewIdentity } from "@/context/PlayerQuickViewContext";
import { api, type PlayerAwardsResponse, type QuickViewResponse } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getPlayerQuickView: vi.fn(),
      getPlayerAwards: vi.fn(),
      getPlayerWeeklyStats: vi.fn(),
      getPlayerNews: vi.fn(),
      getPlayerDepthChart: vi.fn(),
      getPlayerSchedule: vi.fn(),
      getPlayerInjuryHistory: vi.fn(),
    },
  };
});

function identity(overrides: Partial<PlayerQuickViewIdentity> = {}): PlayerQuickViewIdentity {
  return {
    player_id: "p1",
    name: "Player One",
    position: "WR",
    team: "SF",
    age: 24,
    injury_status: null,
    tier: "starter",
    score: 1500,
    overall_rank: 12,
    position_rank: 4,
    opportunity_label: "Lead Receiver",
    overall_rating: 72,
    ...overrides,
  };
}

function quickView(overrides: Partial<QuickViewResponse> = {}): QuickViewResponse {
  return {
    ok: true,
    reason: "",
    stats: {
      seasons: [
        {
          season: 2026,
          season_type: "Regular Season",
          games: 15,
          complete: null,
          label: "2026 Regular Season",
          key_stats: [{ label: "Targets", value: "140", note: "", tone: "reference", percentile: 88 }],
          fantasy: [{ label: "PPR", value: "280.4", note: "", tone: "reference", percentile: 91 }],
          usage: [],
          efficiency: [],
        },
      ],
      college: [],
      college_available: false,
      career_totals_available: false,
      position: "WR",
      overall_rating: 72,
      prime_window: null,
    },
    bio: {
      years_in_league: "3 seasons",
      draft_capital: "2023 / Round 1 / Pick 12",
      college: "Ohio State",
      height: "6'2\"",
      weight: "205 lb",
      bye_week: "",
      contract_status: "",
    },
    model: {
      market_score: 80,
      opportunity_score: 70,
      scarcity_score: 60,
      role_score: 90,
      age_score: 75,
      age_score_label: "Age Score",
      opportunity_confidence: 85,
      workload_trend: "Stable",
      usage_trend: { direction: "up", trend_pct: 12, confidence_label: "High confidence", arrow: "↑", tone: "positive" },
      depth_chart_note: null,
      decision_fit_narrative: "Market value (92nd percentile at WR) is the biggest driver of this valuation.",
      market_rating: 91,
      opportunity_rating: 84,
      scarcity_rating: 62,
      role_rating: 73,
      durability_rating: 58,
    },
    ...overrides,
  };
}

function awardsResult(overrides: Partial<PlayerAwardsResponse> = {}): PlayerAwardsResponse {
  return {
    ok: true,
    reason: "",
    awards: [
      {
        badge_id: "a1",
        category: "fantasy_finish",
        family: "positional_finish",
        title: "Top-3 WR Finish",
        short_label: "Top-3 WR",
        tier: "gold",
        season: 2025,
        rank: 2,
        metric_value: null,
        description: "Finished 2nd among WRs in PPR scoring.",
        occurrence_count: 1,
      },
    ],
    ...overrides,
  };
}

describe("PlayerQuickView", () => {
  beforeEach(() => {
    vi.mocked(api.getPlayerQuickView).mockReset();
    vi.mocked(api.getPlayerAwards).mockReset();
    vi.mocked(api.getPlayerWeeklyStats).mockReset();
    window.sessionStorage.clear(); // the last tab is remembered per session
    vi.mocked(api.getPlayerNews).mockReset();
    vi.mocked(api.getPlayerNews).mockResolvedValue({ ok: true, items: [], injury_item: null });
    vi.mocked(api.getPlayerDepthChart).mockReset();
    vi.mocked(api.getPlayerSchedule).mockReset();
    vi.mocked(api.getPlayerSchedule).mockResolvedValue({ ok: true, team: null, weeks: [] });
    vi.mocked(api.getPlayerDepthChart).mockResolvedValue({ ok: true, team: null, slot: null, slot_label: null, self_order: null, entries: [], total: 0, reason: "not_on_depth_chart" });
    vi.mocked(api.getPlayerInjuryHistory).mockReset();
    vi.mocked(api.getPlayerInjuryHistory).mockResolvedValue({ ok: true, current: null, seasons: [], career_games_missed: 0, since_season: 2021 });
    // Benign default (no weeks played) so tests unrelated to the weekly
    // chart don't need to mock this fetch themselves.
    vi.mocked(api.getPlayerWeeklyStats).mockResolvedValue({ ok: true, season: 2026, weeks: [] });
  });

  it("shows a loading state before the detail/awards requests resolve", async () => {
    vi.mocked(api.getPlayerQuickView).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.getPlayerAwards).mockReturnValue(new Promise(() => {}));

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);

    expect(screen.getByText("Player One")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: /Loading player detail/ })).toBeInTheDocument();
  });

  // coridian_, 2026-10-20: "it expands the background of the PQV as those
  // modules load in and looks very clunky" — instead of a single bare
  // status line, the loading body now renders a skeleton shaped like the
  // eventual content (a chart-height placeholder plus stat-tile grids
  // reusing the real .pqv-stat-row/.pqv-stat-grid classes) so the modal's
  // height is already roughly reserved and swapping in the real content
  // doesn't visibly grow the sheet.
  it("renders a sized skeleton (not just a status line) while detail/awards are loading", () => {
    vi.mocked(api.getPlayerQuickView).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.getPlayerAwards).mockReturnValue(new Promise(() => {}));

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);

    // Chart-height placeholder, reserving WeeklyPointsChart's own
    // CHART_HEIGHT footprint ahead of time.
    const chartSkeleton = Array.from(document.body.querySelectorAll<HTMLElement>(".pqv-skeleton-line")).find((el) => el.style.height === "160px") ?? null;
    expect(chartSkeleton).toBeInTheDocument();
    expect(chartSkeleton?.style.height).toBe("160px");
    // Stat-tile skeletons reuse the real tile classes so the grid is
    // already the right shape/height before real data lands.
    expect(document.body.querySelectorAll(".pqv-stat-row.pqv-skeleton-tile").length).toBeGreaterThan(0);
    // Decorative — never double-announced to assistive tech alongside the
    // one real sr-only status line.
    expect(document.body.querySelector('[aria-hidden="true"] .pqv-skeleton-line')).toBeInTheDocument();
  });

  // coridian_, 2026-10-19 (screenshot): "the contributor tag doesnt make
  // sense if he hasnt been playing much" — tier/opportunity_label are
  // available from the `identity` prop immediately, no fetch needed.
  it("explains a low tier vs. high right-now opportunity (e.g. an injury-driven promotion)", () => {
    vi.mocked(api.getPlayerQuickView).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.getPlayerAwards).mockReturnValue(new Promise(() => {}));

    render(
      <PlayerQuickView
        identity={identity({ tier: "Contributor", opportunity_label: "Elite Opportunity" })}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/reflects value over the full season/)).toBeInTheDocument();
  });

  it("stays quiet when tier and opportunity_label don't contradict", () => {
    vi.mocked(api.getPlayerQuickView).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.getPlayerAwards).mockReturnValue(new Promise(() => {}));

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);

    expect(screen.queryByText(/reflects value over the full season/)).not.toBeInTheDocument();
  });

  it("Overview opens with our read and the key numbers (league scoring, next game), then news and the depth chart", async () => {
    const base = quickView();
    base.stats!.seasons[0].fantasy = [{ label: "PPR PPG", value: "18.7", note: "", tone: "reference", percentile: 91 }];
    vi.mocked(api.getPlayerQuickView).mockResolvedValue({ ...base, league_ppg: 15.2 });
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
    vi.mocked(api.getPlayerNews).mockResolvedValue({
      ok: true,
      injury_item: null,
      items: [{ id: "n1", title: "Sample headline", url: "https://example.com/n1", source: "Wire", published: "2026-12-30T10:00:00Z" }],
    } as never);
    vi.mocked(api.getPlayerSchedule).mockResolvedValue({
      ok: true,
      team: "KC",
      weeks: [{ week: 17, opponent: "DEN", is_home: false, played: true, bye: false }, { week: 18, opponent: "LV", is_home: false, played: false, bye: false }],
    } as never);

    render(<PlayerQuickView identity={identity({ leagueId: "L1", leagueName: "Sample League" })} onClose={vi.fn()} />);

    await waitFor(() => expect(api.getPlayerQuickView).toHaveBeenCalledWith("p1", "L1"));
    const tiles = await screen.findByTestId("headline-tiles");
    // The next game moved to the numbers row at the top; the Overview's headline tiles no longer repeat it.
    const numbers = screen.getByTestId("pqv-numbers");
    await waitFor(() => expect(numbers).toHaveTextContent("@ LV"));
    expect(numbers).toHaveTextContent("Wk 18");
    expect(tiles).not.toHaveTextContent("@ LV");
    expect(tiles).toHaveTextContent("League PPG15.2");
    expect(tiles).not.toHaveTextContent("18.7");
    const headline = await screen.findByText("Sample headline");
    expect(tiles.compareDocumentPosition(headline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("renders stats, model sub-ratings, decision fit, awards, and bio once loaded", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);

    await waitFor(() => expect(api.getPlayerQuickView).toHaveBeenCalledWith("p1", null));
    await waitFor(() => expect(api.getPlayerAwards).toHaveBeenCalledWith("p1"));

    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());

    expect(screen.getByText(/Market value \(92nd percentile at WR\)/)).toBeInTheDocument();
    // All 5 Model ratings present -> the radar chart renders (coridian_,
    // 2026-10-18: "have that multi-axis thing") instead of the flat chip
    // row; its accessible summary carries the same real numbers.
    // The radar is a lazy chunk (next/dynamic), so await it rather than assume it is mounted.
    // The Model radar now lives behind a tap on the Player score tile (no standalone section).
    expect(screen.queryByRole("heading", { name: "Model" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Why: Player score/ }));
    expect(await screen.findByText(/MKT 91, OPP 84, SCR 62, ROLE 73, DUR 58/)).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog", { name: "What OVR means" }), { key: "Escape" });
    // The body is split into tabs: Overview (decision fit, above), Stats, Outlook and Profile (awards, bio).
    expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
    // coridian_, 2026-10-18: "Starter and usage still need to be color
    // coordinated" — the tier chip matches the avatar's own prestige-ring
    // color (same resolvePlayerTier source), and the usage chip carries
    // its real positive/negative tone instead of the same flat gray as
    // every other inert chip.
    // Header redesign (owner concept, 2026-10-21): the tier is a rounded
    // archetype pill bordered in that same prestige color, and usage is a
    // stat tile toned by the trend's direction.
    // Design A (2026-12-31): the tier is one word in the quiet line atop the Overview (the avatar ring keeps the tier colour).
    expect(screen.getByTestId("pqv-ov-line")).toHaveTextContent("Starter tier");
    const usageTile = screen.getByTestId("pqv-usage-tile");
    expect(usageTile).toHaveAttribute("data-tone", "positive");
    expect(usageTile).toHaveTextContent("12%");

    fireEvent.click(screen.getByRole("tab", { name: "Profile" }));
    expect(screen.getByText(/Top-3 WR/)).toBeInTheDocument();
    expect(screen.getByText("Ohio State")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Stats" }));
    expect(screen.getByText("Targets")).toBeInTheDocument();
    expect(screen.getByText("140")).toBeInTheDocument();
    expect(screen.getByText("88th")).toBeInTheDocument();

    // coridian_, 2026-10-20 ("too much space") and 2026-11-02 ("didn't look
    // great"): each stat is a compact row (label + value on one line, a thin
    // percentile bar with its ordinal on the next), grouped in a card whose
    // header names the position pool and season once.
    const targetsRow = screen.getByText("Targets").closest(".sr");
    expect(targetsRow).toBeInTheDocument();
    expect(targetsRow?.querySelector(".sr-bar")).toBeInTheDocument();
    expect(screen.getAllByText("Percentile vs WRs · 2026").length).toBeGreaterThan(0);
  });

  // coridian_, 2026-10-19: "was there any way for us to predict (scenario)
  // something like cam skattebo having 0 snaps and relaying that to
  // USERS?"
  it("shows a real depth-chart-order move as a plain-language note", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(
      quickView({ model: { ...quickView().model!, depth_chart_note: "Moved up 1 spot on the depth chart since last week." } }),
    );
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);

    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
    expect(screen.getByText("Moved up 1 spot on the depth chart since last week.")).toBeInTheDocument();
  });

  // coridian_, 2026-10-20: "it expands the background of the PQV as those
  // modules load in" — PlayerTrendsPanel.tsx fetches weekly stats on its
  // own, independently of the outer detail/awards gate above, so it used
  // to mount (once that outer gate resolved) showing its own bare
  // "Loading weekly trends…" line and only then grow a second time into
  // the real chart. It now reserves the chart's exact CHART_HEIGHT
  // footprint up front instead.
  it("reserves the weekly chart's height with a skeleton instead of a second growth once it mounts", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
    vi.mocked(api.getPlayerWeeklyStats).mockReturnValue(new Promise(() => {}));

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Outlook" }));

    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());

    const trendsChartSkeleton = Array.from(document.body.querySelectorAll<HTMLElement>(".pqv-skeleton-line")).find((el) => el.style.height === "160px") ?? null;
    expect(trendsChartSkeleton).toBeInTheDocument();
    expect(trendsChartSkeleton?.style.height).toBe("160px");
    expect(screen.getByRole("status", { name: /Loading weekly trends/ })).toBeInTheDocument();
  });

  it("shows the week-by-week points chart once weekly stats load", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
    vi.mocked(api.getPlayerWeeklyStats).mockResolvedValue({
      ok: true,
      season: 2026,
      weeks: [
        { week: 1, fantasy_points_ppr: 18.4, snap_share: 0.82 },
        { week: 2, fantasy_points_ppr: 9.1, snap_share: 0.7 },
      ],
    });

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Outlook" }));

    await waitFor(() => expect(api.getPlayerWeeklyStats).toHaveBeenCalledWith("p1", undefined));
    expect(await screen.findByText("Week by Week · 2026")).toBeInTheDocument();
  });

  // coridian_, 2026-10-19: "need to see other years week by week" — a
  // season with no games played is exactly when a selector back to an
  // earlier season (which might have real data) is most useful, so the
  // section stays visible (with the panel's own empty-season message)
  // instead of disappearing, as it used to.
  it("shows the week-by-week section's own empty-season message (not hidden) when no weeks have been played yet", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
    vi.mocked(api.getPlayerWeeklyStats).mockResolvedValue({
      ok: true,
      season: 2026,
      weeks: [{ week: 1, fantasy_points_ppr: null, snap_share: null }],
    });

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Outlook" }));

    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
    expect(await screen.findByText("Week by Week · 2026")).toBeInTheDocument();
    expect(screen.getByText(/No weekly fantasy points are recorded for the 2026 season yet/)).toBeInTheDocument();
  });

  it("lets the user pick an earlier season and refetches weekly stats for it", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
    vi.mocked(api.getPlayerWeeklyStats).mockResolvedValue({
      ok: true,
      season: 2026,
      weeks: [{ week: 1, fantasy_points_ppr: 18.4, snap_share: 0.82 }],
    });

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Outlook" }));

    await waitFor(() => expect(api.getPlayerWeeklyStats).toHaveBeenCalledWith("p1", undefined));
    expect(await screen.findByLabelText("Season")).toBeInTheDocument();

    vi.mocked(api.getPlayerWeeklyStats).mockResolvedValue({
      ok: true,
      season: 2024,
      weeks: [{ week: 1, fantasy_points_ppr: 11.2, snap_share: 0.6 }],
    });
    fireEvent.change(screen.getByLabelText("Season"), { target: { value: "2024" } });

    await waitFor(() => expect(api.getPlayerWeeklyStats).toHaveBeenCalledWith("p1", 2024));
    expect(await screen.findByText("Week by Week · 2024")).toBeInTheDocument();
  });

  it("calls onClose on Escape, backdrop click, and the close button", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
    const onClose = vi.fn();

    render(<PlayerQuickView identity={identity()} onClose={onClose} />);
    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());

    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByLabelText("Close player details"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("shows a graceful message when the player has no quick-view data", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue({ ok: true, stats: null, bio: null, model: null, reason: "not_found" });
    vi.mocked(api.getPlayerAwards).mockResolvedValue({ ok: true, awards: [], reason: "not_found" });

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());

    expect(screen.queryByText("Awards")).not.toBeInTheDocument();
    expect(screen.queryByText("Model")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Player One" })).toBeInTheDocument();
  });

  it("a failed awards request never takes down the quick view (awards are best-effort)", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockRejectedValue(new Error("boom"));

    render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("tab", { name: "Stats" }));

    expect(screen.queryByText(/This player's detail didn't load/)).not.toBeInTheDocument();
  });

  it("a failed quick view still shows the error for a real player but never inside a sim player's own tabs", async () => {
    vi.mocked(api.getPlayerQuickView).mockRejectedValue(new Error("boom"));
    vi.mocked(api.getPlayerAwards).mockResolvedValue({ ok: true, awards: [], reason: "" });

    const real = render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("tab", { name: "Stats" }));
    expect(await screen.findByText(/This player's detail didn't load/)).toBeInTheDocument();
    real.unmount();

    window.sessionStorage.clear();
    render(<PlayerQuickView identity={identity({ player_id: "4046" })} onClose={vi.fn()} simSections={{ overview: <p>sim overview</p>, stats: <p>sim stats</p> }} />);
    await waitFor(() => expect(api.getPlayerQuickView).toHaveBeenCalledWith("4046", null));
    fireEvent.click(await screen.findByRole("tab", { name: "Stats" }));
    expect(await screen.findByText("sim stats")).toBeInTheDocument();
    expect(screen.queryByText(/This player's detail didn't load/)).not.toBeInTheDocument();
  });

  it("never calls the real endpoints for a sim player whose id is not a Sleeper id", async () => {
    render(<PlayerQuickView identity={identity({ player_id: "DEF-SEA" })} onClose={vi.fn()} simSections={{ overview: <p>sim overview</p> }} />);
    expect(await screen.findByText("sim overview")).toBeInTheDocument();
    expect(api.getPlayerQuickView).not.toHaveBeenCalled();
    expect(api.getPlayerAwards).not.toHaveBeenCalled();
  });

  it("shows the owner as the labelled Owner cue, never as a lone star badge on its own row", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue({ ok: true, awards: [], reason: "" });
    render(
      <PlayerQuickView
        identity={identity({ tags: [{ key: "owner", label: "Your team", tone: "accent" }, { key: "rising", label: "Rising", tone: "success" }, { key: "block", label: "On the block", tone: "warning" }] })}
        onClose={vi.fn()}
      />,
    );
    // Quiet line first; the labelled owner tag is with the rest of his tags under Profile.
    expect(await screen.findByTestId("pqv-ov-line")).toHaveTextContent("Your team");
    expect(screen.queryByTestId("pqv-signal-row")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Profile" }));
    expect(await screen.findByTestId("pqv-owner-tag")).toHaveTextContent("Your team");
    expect(screen.queryByLabelText("Your player")).not.toBeInTheDocument();
  });

  it("renders a Compare link only when leagueId is provided", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());

    const { rerender } = render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
    expect(screen.queryByText("Compare")).not.toBeInTheDocument();

    rerender(
      <PlayerQuickView identity={identity({ leagueId: "league-1", leagueName: "My League" })} onClose={vi.fn()} />,
    );
    const link = screen.getByText("Compare");
    expect(link.closest("a")).toHaveAttribute("href", "/player-compare/league-1?a=p1&name=My%20League");
  });

  // coridian_, 2026-10-19: "the pqv on the app has tabs that the site
  // doesnt. Thats a consistency error" — the actual product fix: a real
  // link from this condensed modal to the full Player Profile page (mobile's
  // Stats/Trends/Schedule/Career/Model tabs), gated the same way the
  // Compare link already is (both need a league context to deep-link into).
  it("renders Compare and the Full page menu item only when leagueId is provided", async () => {
    vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
    vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());

    const { rerender } = render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
    expect(screen.queryByRole("link", { name: "Full page" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Compare" })).not.toBeInTheDocument();

    rerender(
      <PlayerQuickView identity={identity({ leagueId: "league-1", leagueName: "My League" })} onClose={vi.fn()} />,
    );
    expect(screen.getByRole("link", { name: "Compare" })).toHaveAttribute("href", "/player-compare/league-1?a=p1&name=My%20League");
    fireEvent.click(screen.getByRole("button", { name: /More actions/ }));
    expect(screen.getByRole("menuitem", { name: "Full page" })).toHaveAttribute("href", "/players/league-1/p1?name=My%20League");
  });

  // coridian_, 2026-11-13: "inside of Fantasy Sim there should not be real news in there whatsoever."
  describe("inside Fantasy Sim (simOverlay): no real-world news, injury notes, depth-chart note or bye", () => {
    const realItem = {
      title: "REAL HEADLINE Player One placed on injured reserve",
      link: "https://example.com/ir",
      source: "ESPN",
      summary: "REAL SUMMARY out at least four games.",
      published_ts: Date.now() / 1000 - 3 * 86400,
      event_type: "injury/status",
      speculative: false,
    };
    const realAvailability = {
      status: "IR",
      label: "Injured Reserve",
      severity: "out" as const,
      unavailable: true,
      body_part: "Hamstring",
      report: null,
      return_note: "REAL return note",
    };

    it("never fetches or renders real news, availability, depth-chart note or real bye, but keeps the sim's own overlay", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(
        quickView({
          identity: { player_id: "p1", name: "Player One", team: "HOU", position: "WR", age: 24, status: "Active", value_score: 1500, overall_rating: 72, value_note: "", bye_week: 8, on_bye_this_week: true, availability: realAvailability },
          model: { ...quickView().model!, depth_chart_note: "REAL depth chart note: moved up 1 spot." },
          bio: { ...quickView().bio!, bye_week: "Week 8 (real)", contract_status: "REAL contract through 2028" },
        }),
      );
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerNews).mockResolvedValue({ ok: true, items: [realItem], injury_item: realItem });

      render(<PlayerQuickView identity={identity({ player_id: "4046", injury_status: "Out" })} onClose={vi.fn()} simOverlay={<p>Sim overlay: Out 2 weeks (sim world)</p>} />);

      await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
      await screen.findByText("Sim overlay: Out 2 weeks (sim world)");
      expect(api.getPlayerNews).not.toHaveBeenCalled();
      expect(api.getPlayerDepthChart).not.toHaveBeenCalled();
      expect(api.getPlayerInjuryHistory).not.toHaveBeenCalled();
      for (const real of [/REAL HEADLINE/, /REAL SUMMARY/, /REAL depth chart/, /REAL return note/, /REAL contract/, /Week 8 \(real\)/, /Latest news/i, /No recent news/, /Latest injury report/, /Hamstring/, /Injured Reserve/]) {
        expect(screen.queryByText(real)).not.toBeInTheDocument();
      }
      expect(screen.queryByTestId("pqv-news")).toBeNull();
      expect(screen.queryByTestId("pqv-availability")).toBeNull();
      expect(screen.queryByTestId("pqv-injury-news")).toBeNull();
      expect(screen.queryByTestId("pqv-bye-pill")).toBeNull();
      expect(screen.getByRole("img", { name: /Injury: Out/ })).toBeInTheDocument(); // the sim's own status still shows (static chip, no panel)
      expect(screen.queryByTestId("injury-panel")).toBeNull();
    });

    it("the real Player Quick View (no overlay) is unchanged", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerNews).mockResolvedValue({ ok: true, items: [realItem], injury_item: null });
      render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
      expect(await screen.findByTestId("pqv-news")).toHaveTextContent("REAL HEADLINE");
    });
  });

  // coridian_, 2026-11-13: the sim feels like 2K: it starts at the end of the last finished real season; nothing current.
  describe("inside Fantasy Sim: real data is cut as-of the sim's start season", () => {
    const season = (year: number, targets: string) => ({
      season: year,
      season_type: "Regular Season",
      games: 15,
      complete: null,
      label: `${year} Regular Season`,
      key_stats: [{ label: "Targets", value: targets, note: "", tone: "reference" as const, percentile: 88 }],
      fantasy: [{ label: "PPR", value: "280.4", note: "", tone: "reference" as const, percentile: 91 }],
      usage: [],
      efficiency: [],
    });
    const award = (id: string, year: number | null, title: string) => ({
      badge_id: id, category: "fantasy_finish", family: "positional_finish", title, short_label: title, tier: "gold" as const, season: year,
      rank: 1, metric_value: null, description: `${title} in ${year}`, occurrence_count: 1,
    });

    it("shows seasons up to the as-of season (and awards), and never the in-progress season, usage trend or weekly trends", async () => {
      const base = quickView();
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(
        quickView({
          stats: { ...base.stats!, seasons: [season(2026, "CURRENT-2026-TARGETS"), season(2025, "PRIOR-2025-TARGETS"), season(2024, "PRIOR-2024-TARGETS")] },
          model: { ...base.model!, usage_trend: { direction: "up", trend_pct: 33, confidence_label: "High confidence", arrow: "↑", tone: "positive" } },
        }),
      );
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult({ awards: [award("a1", 2025, "AWARD-2025"), award("a2", 2026, "AWARD-2026-CURRENT"), award("a3", null, "AWARD-UNDATED")] }));
      vi.mocked(api.getPlayerWeeklyStats).mockResolvedValue({ ok: true, season: 2026, weeks: [{ week: 1, fantasy_points_ppr: 99, snap_share: 0.9 }] });

      render(<PlayerQuickView identity={identity({ player_id: "4046" })} onClose={vi.fn()} asOfSeason={2025} simOverlay={<p>Sim overlay</p>} />);

      await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
      fireEvent.click(screen.getByRole("tab", { name: "Stats" }));
      expect(screen.getAllByText(/2025 Regular Season/).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/2024 Regular Season/).length).toBeGreaterThan(0);
      expect(screen.getAllByText("Targets").length).toBeGreaterThan(0);
      expect(screen.queryByText(/2026 Regular Season/)).toBeNull();
      expect(screen.queryByText("CURRENT-2026-TARGETS")).toBeNull();
      fireEvent.click(screen.getByRole("tab", { name: "Profile" }));
      expect(screen.getByText(/AWARD-2025/)).toBeInTheDocument();
      expect(screen.queryByText(/AWARD-2026-CURRENT/)).toBeNull();
      expect(screen.queryByText(/AWARD-UNDATED/)).toBeNull(); // cannot be placed in time, never guessed
      expect(screen.queryByTestId("pqv-usage-tile")).toBeNull(); // the real current usage trend
      expect(screen.queryByText(/Week by Week · 2026/)).toBeNull(); // no current-season game logs / weekly trends
      expect(api.getPlayerWeeklyStats).not.toHaveBeenCalled();
    });

    it("the real PQV (no sim) still shows the current season", async () => {
      const base = quickView();
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView({ stats: { ...base.stats!, seasons: [season(2026, "CURRENT-2026-TARGETS"), season(2025, "PRIOR-2025-TARGETS")] } }));
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
      await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
      fireEvent.click(screen.getByRole("tab", { name: "Stats" }));
      expect(screen.getAllByText(/2026 Regular Season/).length).toBeGreaterThan(0);
    });
  });

  describe("availability and latest news", () => {
    const irIdentity = {
      player_id: "p1",
      name: "Player One",
      team: "HOU",
      position: "WR",
      age: 24,
      status: "Active",
      value_score: 1500,
      overall_rating: 72,
      value_note: "",
      bye_week: 8,
      on_bye_this_week: true,
      availability: {
        status: "IR",
        label: "Injured Reserve",
        severity: "out" as const,
        unavailable: true,
        body_part: "Hamstring",
        report: null,
        return_note: "No return date reported",
      },
    };
    const injuryItem = {
      title: "Player One placed on injured reserve",
      link: "https://example.com/ir",
      source: "ESPN",
      summary: "Out at least four games.",
      published_ts: Date.now() / 1000 - 3 * 86400,
      event_type: "injury/status",
      speculative: false,
    };

    // Intentional change (coridian_, 2026-12-18): the black availability block and the separate injury headline block are
    // replaced by ONE injury chip beside the name that opens ONE panel.
    it("shows one IR chip beside the name; tapping it opens one panel with body part, unknown return, and the injury headline", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView({ identity: irIdentity }));
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerNews).mockResolvedValue({ ok: true, items: [injuryItem], injury_item: injuryItem });

      render(<PlayerQuickView identity={identity({ injury_status: "IR" })} onClose={vi.fn()} />);

      const chip = await screen.findByTestId("injury-chip");
      await waitFor(() => expect(chip).toHaveAttribute("aria-label", "Injury: Injured reserve, Hamstring, return date unknown"));
      expect(chip).toHaveAttribute("aria-expanded", "false");
      expect(chip).toHaveAttribute("data-tone", "danger");
      expect(chip).toHaveTextContent("IR | ? wks");
      expect(screen.queryByTestId("pqv-availability")).not.toBeInTheDocument();
      expect(screen.queryByTestId("pqv-injury")).not.toBeInTheDocument();
      fireEvent.click(chip);
      expect(chip).toHaveAttribute("aria-expanded", "true");
      const panel = await screen.findByTestId("injury-panel");
      expect(panel).toHaveTextContent("Injured reserve");
      expect(panel).toHaveTextContent("Hamstring");
      expect(screen.getByTestId("injury-panel-return")).toHaveTextContent("?");
      const headline = screen.getByTestId("injury-panel-news");
      expect(headline).toHaveTextContent("Player One placed on injured reserve");
      expect(headline.querySelector("a")).toHaveAttribute("href", "https://example.com/ir");
      // No raw "Ir" chip, and bye is a single secondary pill (no warning badge).
      expect(screen.queryByText("Health: Ir")).not.toBeInTheDocument();
      expect(screen.queryByText("On bye this week")).not.toBeInTheDocument();
      // The bye moved from the meta line into the Overview's quiet line.
      expect(screen.getByTestId("pqv-ov-line")).toHaveTextContent("Bye 8 (this week)");
    });

    it("does not repeat the injury headline in Latest news", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView({ identity: irIdentity }));
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerNews).mockResolvedValue({ ok: true, items: [injuryItem], injury_item: injuryItem });
      render(<PlayerQuickView identity={identity({ injury_status: "IR" })} onClose={vi.fn()} />);
      fireEvent.click(await screen.findByTestId("injury-chip"));
      await screen.findByTestId("injury-panel-news");
      expect(screen.getAllByText("Player One placed on injured reserve")).toHaveLength(1);
      expect(screen.queryByText("See all news")).not.toBeInTheDocument();
    });

    it("makes no causal claim when no injury news is found", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView({ identity: irIdentity }));
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());

      render(<PlayerQuickView identity={identity({ injury_status: "IR" })} onClose={vi.fn()} />);

      fireEvent.click(await screen.findByTestId("injury-chip"));
      await screen.findByTestId("injury-panel");
      await screen.findByText("No recent news");
      expect(screen.queryByTestId("injury-panel-news")).not.toBeInTheDocument();
    });

    it("shows a yellow, still chip for Questionable", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView({ identity: { ...irIdentity, availability: { ...irIdentity.availability, status: "Questionable", label: "Questionable", severity: "question" as const, unavailable: false } } }));
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      render(<PlayerQuickView identity={identity({ injury_status: "Questionable" })} onClose={vi.fn()} />);
      const chip = await screen.findByTestId("injury-chip");
      expect(chip).toHaveAttribute("data-tone", "warning");
      expect(screen.queryByTestId("injury-chip-pulse")).not.toBeInTheDocument();
    });

    it("lists up to 3 latest items with a See all news link", async () => {
      const items = [1, 2, 3, 4].map((n) => ({ ...injuryItem, title: `Item ${n}`, link: `https://example.com/${n}` }));
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerNews).mockResolvedValue({ ok: true, items, injury_item: null });

      render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);

      const section = await screen.findByTestId("pqv-news");
      expect(section).toHaveTextContent("Item 1");
      expect(section).toHaveTextContent("Item 3");
      expect(section).not.toHaveTextContent("Item 4");
      expect(screen.getByText("See all news").closest("a")).toHaveAttribute("href", "/news?player=p1&name=Player+One");
      expect(api.getPlayerNews).toHaveBeenCalledWith("p1", 3, { groupDuplicates: true });
    });

    it("points See all news at the full profile's News tab when a league is known", async () => {
      const items = [1, 2].map((n) => ({ ...injuryItem, title: `Item ${n}`, link: `https://example.com/${n}` }));
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerNews).mockResolvedValue({ ok: true, items, injury_item: null });

      render(<PlayerQuickView identity={identity({ leagueId: "league-1", leagueName: "My League" })} onClose={vi.fn()} />);

      await screen.findByTestId("pqv-news");
      expect(screen.getByText("See all news").closest("a")).toHaveAttribute(
        "href",
        "/players/league-1/p1?name=My%20League&tab=news",
      );
    });

    it("shows a skeleton while news loads and never blocks the sheet; a news failure renders nothing", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerNews).mockReturnValue(new Promise(() => {}));
      const { unmount } = render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
      await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
      expect(screen.getByTestId("pqv-news-skeleton")).toBeInTheDocument();
      expect(screen.getByTestId("pqv-advice")).toBeInTheDocument(); // the one sentence (was the Decision Fit card)
      unmount();

      vi.mocked(api.getPlayerNews).mockRejectedValue(new Error("boom"));
      render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
      await waitFor(() => expect(screen.queryByTestId("pqv-news-skeleton")).not.toBeInTheDocument());
      expect(screen.queryByText("Latest news")).not.toBeInTheDocument();
      expect(screen.queryByText("No recent news")).not.toBeInTheDocument();
    });

    it("shows no injury chip for a healthy player", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView({ identity: { ...irIdentity, availability: null } }));
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
      await screen.findByText("No recent news");
      expect(screen.queryByTestId("injury-chip")).not.toBeInTheDocument();
    });
  });

  describe("the top (design A)", () => {
    it("opens at half height with at most two lines of the sentence, the server sentence only once it is known, and pulls up to the whole sentence", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
      const advice = await screen.findByTestId("pqv-advice");
      expect(advice).toHaveTextContent("Market value (92nd percentile at WR) is the biggest driver of this valuation.");
      expect(advice).toHaveAttribute("data-lines", "2");
      expect(document.querySelector(".pqv-modal")).toHaveAttribute("data-snap", "peek");
      fireEvent.click(screen.getByRole("button", { name: /Expand player sheet|Shrink player sheet/ }));
      expect(document.querySelector(".pqv-modal")).toHaveAttribute("data-snap", "full");
      expect(screen.getByTestId("pqv-advice")).toHaveAttribute("data-lines", "all");
    });

    it("writes no sentence when the server has none, and keeps the three numbers in place while data loads", async () => {
      const model = { ...quickView().model!, decision_fit_narrative: "" };
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView({ model }));
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerSchedule).mockReturnValue(new Promise(() => {}));
      render(<PlayerQuickView identity={identity({ leagueId: "L1", leagueName: "Sample League" })} onClose={vi.fn()} />);
      expect(screen.getByTestId("pqv-numbers")).toHaveAttribute("aria-busy", "true");
      expect(within(screen.getByTestId("pqv-numbers")).getAllByText(/./).length).toBeGreaterThan(0);
      await waitFor(() => expect(screen.queryByRole("status", { name: /Loading player detail/ })).not.toBeInTheDocument());
      expect(screen.queryByTestId("pqv-advice")).toBeNull();
      expect(screen.getByTestId("pqv-numbers")).toHaveTextContent("Value · #12");
    });

    it("shows Value, the next game with its defense tier and the projection from the schedule", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      vi.mocked(api.getPlayerSchedule).mockResolvedValue({
        ok: true,
        team: "SF",
        weeks: [{ week: 10, opponent: "SEA", is_home: true, played: false, bye: false, opponent_defense_tier: "weak", projection: { status: "ok", point_estimate: 17.44, low: 9, high: 25, confidence: "medium", opponent: "SEA" } }],
      } as never);
      render(<PlayerQuickView identity={identity({ leagueId: "L1", leagueName: "Sample League" })} onClose={vi.fn()} />);
      const numbers = screen.getByTestId("pqv-numbers");
      await waitFor(() => expect(numbers).toHaveTextContent("vs SEA"));
      expect(numbers).toHaveTextContent("Wk 10 · soft");
      expect(numbers).toHaveTextContent("17.4");
      expect(numbers).toHaveTextContent("1,500");
    });

    it("has one action row and no pinned footer: the main action, Compare and the menu", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView());
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      render(<PlayerQuickView identity={identity({ leagueId: "L1", leagueName: "Sample League" })} onClose={vi.fn()} />);
      await screen.findByTestId("pqv-actions");
      expect(document.querySelector("[data-floating-footer]")).toBeNull();
      expect(screen.getAllByRole("link", { name: "Compare" })).toHaveLength(1);
    });

    it("moves the usage trend, the mismatch and depth-chart notes and the quiet line into the Overview", async () => {
      vi.mocked(api.getPlayerQuickView).mockResolvedValue(quickView({ model: { ...quickView().model!, depth_chart_note: "Moved up 1 spot on the depth chart since last week." } }));
      vi.mocked(api.getPlayerAwards).mockResolvedValue(awardsResult());
      render(<PlayerQuickView identity={identity()} onClose={vi.fn()} />);
      const head = await screen.findByTestId("pqv-ov-head");
      expect(head).toHaveTextContent("Starter tier");
      expect(head).toHaveTextContent("Lead Receiver");
      expect(head).toHaveTextContent("Moved up 1 spot on the depth chart since last week.");
      expect(await screen.findByTestId("pqv-usage-tile")).toHaveTextContent("Up 12%");
      const tab = screen.getByRole("tabpanel");
      expect(tab).toContainElement(head);
    });
  });
});
