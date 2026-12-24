import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PlayerUsageBlock } from "./PlayerUsageBlock";
import { api, type UsageProfile } from "@/lib/api";
import { formatUsageDelta, formatUsageValue, hasUsageContent } from "@/lib/usageProfilePresentation";

function profile(overrides: Partial<UsageProfile> = {}): UsageProfile {
  return {
    status: "ok",
    season: 2026,
    games_played: 8,
    metrics: [
      { key: "snap_share", label: "Snap share", unit: "pct", source: "sleeper", last4: 0.78, last8: 0.66, prior: 0.55, season: 0.66, delta_last4_vs_prior: 0.23, direction: "up", games_with_data: 8, explorer_key: "snap", percentile: 83 },
      { key: "opportunities", label: "Opportunities / game", unit: "count", source: "sleeper", last4: 12.5, last8: 10, prior: 7.5, season: 10, delta_last4_vs_prior: 5, direction: "up", games_with_data: 8 },
    ],
    flags: [
      { key: "role_expanding", label: "Role expanding", tone: "positive", explanation: "His role is growing: snap share is 78% over the last 4 games vs 55% before (+23 pts).", evidence_metrics: ["snap_share"] },
    ],
    advanced: { available: true, through_week: 8, as_of: "t" },
    not_available: [{ key: "routes_run", label: "Routes run / yards per route run", reason: "x" }],
    attribution: { text: "Usage stats: nflverse (nflverse.com), CC BY 4.0", url: "https://www.nflverse.com/", license: "CC BY 4.0" },
    ...overrides,
  };
}

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getPercentileExplorer: vi.fn() } };
});

describe("PlayerUsageBlock", () => {
  it("opens the shared Percentile Explorer for a usage row, with the sample stated", async () => {
    vi.mocked(api.getPercentileExplorer).mockResolvedValue({
      ok: true, reason: "", stat: "snap", label: "Snap Share", format: "share", pool: "position", position: "WR", season: 2026,
      scopes: ["season"], pool_size: 40,
      sample_note: "WRs with at least 4 games played in 2026; season average of weekly values",
      bins: [{ count: 5, pct_start: 0, pct_end: 100, value_start: 10, value_end: 90 }],
      player: { player_id: "p1", name: "Player One", team: "SF", position: "WR", value: 66, percentile: 83 },
      nearby: [],
    });
    render(<PlayerUsageBlock profile={profile()} position="WR" playerId="p1" />);
    fireEvent.click(screen.getByRole("button", { name: "Snap share percentile explorer" }));
    await waitFor(() => expect(api.getPercentileExplorer).toHaveBeenCalledWith("p1", "snap", "position", true));
    expect(await screen.findByTestId("pe-sample-note")).toHaveTextContent(/at least 4 games played in 2026/);
  });

  it("shows the neutral injury-affected note, never a role-shrinking chip", () => {
    render(
      <PlayerUsageBlock
        profile={profile({
          flags: [{ key: "injury_affected", label: "Injury-affected", tone: "neutral", explanation: "His usage dipped in week 11, but he was dealing with an injury then, so the drop is not read as a role change. Trends here use his healthy games only.", evidence_metrics: [] }],
        })}
        position="TE"
        playerId="p1"
      />,
    );
    expect(screen.getByText("Injury-affected")).toHaveClass("pqv-chip");
    expect(screen.getByText("Injury-affected")).not.toHaveClass("pqv-chip--warning");
    expect(screen.queryByText(/role shrinking/i)).toBeNull();
    expect(screen.getByText(/not read as a role change/)).toBeInTheDocument();
  });

  it("renders the flag explanation, rolling table, data note and nflverse credit", () => {
    render(<PlayerUsageBlock profile={profile()} position="WR" playerId="p1" />);
    expect(screen.getByText("Role expanding")).toBeInTheDocument();
    expect(screen.getByText(/snap share is 78% over the last 4 games/)).toBeInTheDocument();
    expect(screen.getByText("Snap share")).toBeInTheDocument();
    expect(screen.getByText("66%")).toBeInTheDocument();
    expect(screen.getByText(/Last 4: 78% \(\+23 pts vs earlier\)/)).toBeInTheDocument();
    // percentile bar row names the pool and season
    expect(screen.getByText("83rd")).toBeInTheDocument();
    expect(screen.getByText("Percentile vs WRs · 2026")).toBeInTheDocument();
    expect(screen.getByText(/through Week 8/)).toBeInTheDocument();
    expect(screen.getByText(/Not shown: Routes run/)).toBeInTheDocument();
    const credit = screen.getByRole("link", { name: /nflverse/ });
    expect(credit).toHaveAttribute("href", "https://www.nflverse.com/");
  });

  it("states missing advanced data instead of hiding it", () => {
    render(<PlayerUsageBlock profile={profile({ flags: [], advanced: { available: false, reason: "advanced_stats_file_unavailable" } })} />);
    expect(screen.getByText(/not available for this player right now/)).toBeInTheDocument();
  });

  it("explains a held-back sample and renders nothing for uncovered positions", () => {
    const { container, rerender } = render(
      <PlayerUsageBlock profile={profile({ status: "building_sample", flags: [], status_note: "Trend flags need 7 played games; this player has 5." })} />,
    );
    expect(screen.getByText(/need 7 played games/)).toBeInTheDocument();
    rerender(<PlayerUsageBlock profile={profile({ status: "not_covered", metrics: [], flags: [] })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("surfaces a computation failure explicitly", () => {
    render(<PlayerUsageBlock profile={{ status: "unavailable", metrics: [], flags: [] }} />);
    expect(screen.getByRole("status")).toHaveTextContent(/could not be calculated/);
  });
});

describe("usage presentation helpers", () => {
  it("formats shares, counts and nulls", () => {
    const share = profile().metrics[0];
    const count = profile().metrics[1];
    expect(formatUsageValue(share, 0.783)).toBe("78%");
    expect(formatUsageValue(count, 12.54)).toBe("12.5");
    expect(formatUsageValue(count, null)).toBe("–");
    expect(formatUsageDelta(share)).toBe("+23 pts");
    expect(formatUsageDelta(count)).toBe("+5.0");
    expect(hasUsageContent(null)).toBe(false);
  });

  it("shows only Sleeper-basic usage plus the Pro teaser and nflverse credit for a gated (Free) profile", () => {
    const gated = profile({
      status: "free",
      gated: true,
      gating: {
        gated: true, required: "pro", unlocks: ["Air-yards share", "Last-4 and last-8 game trends"],
        upsell: { title: "Advanced usage is a Pro feature", body: "x" },
      },
      flags: [],
      advanced: undefined,
      not_available: undefined,
      metrics: [
        { key: "snap_share", label: "Snap share", unit: "pct", source: "sleeper", season: 0.66, games_with_data: 8, explorer_key: "snap", percentile: 83 },
      ],
    });
    expect(hasUsageContent(gated)).toBe(true);
    render(<PlayerUsageBlock profile={gated} position="WR" />);
    expect(screen.getByTestId("usage-pro-teaser")).toBeTruthy();
    expect(screen.getByText("Air-yards share")).toBeTruthy();
    expect(screen.getByText("Snap share")).toBeTruthy();
    expect(screen.queryByText(/Last 4:/)).toBeNull();
    expect(screen.queryByText("Role expanding")).toBeNull();
    expect(screen.getByTestId("usage-credit").textContent).toContain("nflverse");
  });
});

describe("PlayerUsageBlock why this flag", () => {
  it("opens the numbers behind the flag: last 4 vs season, games of data, totals and the sample size", () => {
    const p = profile();
    p.metrics[0] = { ...p.metrics[0], season_total: 214, last4_total: 120, percentile_note: "Small sample" };
    render(<PlayerUsageBlock profile={p} position="WR" playerId="p1" />);
    expect(screen.queryByTestId("usage-why-rows")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Why this flag" }));
    const rows = screen.getByTestId("usage-why-rows");
    expect(rows).toHaveTextContent("Snap share: Last 4 78% vs season 66% · 8 games of data · season total 214, last 4 120 · Small sample");
    expect(screen.getByTestId("usage-why-sample")).toHaveTextContent("Based on 8 games");
  });

  it("offers no expander when the flag names no metric on the profile", () => {
    const p = profile();
    p.flags = [{ ...p.flags[0], evidence_metrics: [] }];
    render(<PlayerUsageBlock profile={p} position="WR" playerId="p1" />);
    expect(screen.queryByTestId("usage-why")).toBeNull();
  });
});
