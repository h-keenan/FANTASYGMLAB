import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { FounderAnalyticsContent } from "./FounderAnalyticsContent";
import type { FounderAnalyticsReport } from "@/lib/api";

function report(overrides: Partial<FounderAnalyticsReport> = {}): FounderAnalyticsReport {
  return {
    window_key: "7d",
    window_label: "Last 7 days",
    measured: true,
    event_count: 128,
    sessions: 42,
    anonymous_users: 30,
    bot_filtered_sessions: 7,
    hashed_accounts: 12,
    product_modules: [
      { module: "trade_hub", users: 10, sessions: 12, views: 20, meaningful_interactions: 5 },
    ],
    decision_engagement: [{ event: "trade_hub_opened", label: "Trade Hub opened", count: 7 }],
    premium: [{ event: "premium_viewed", label: "Pro page opens", count: 3 }],
    checkout_intervals: { monthly: 2 },
    errors: { ValueError: 1 },
    error_sessions: 1,
    performance: { startup_complete: { p50: 400, p90: 900, p95: 1200, n: 20 } },
    startup_latency_buckets: { fast: 15 },
    storage: {
      kind: "supabase",
      file_name: "analytics_events",
      directory: "supabase",
      exists: true,
      size_bytes: 0,
      writes_enabled: true,
      retention_days: 120,
      survives_render_deploy: true,
      multi_instance: "Durable Supabase table — counts are cluster-wide across every instance.",
      scope_label: "All app instances (Supabase-backed) — not host-local.",
    },
    unavailable: [],
    partial_notes: ["Counts are measured events from the durable Supabase log."],
    ...overrides,
  };
}

describe("FounderAnalyticsContent", () => {
  it("renders the storage honesty banner, summary tiles, and named-count sections", () => {
    render(<FounderAnalyticsContent data={report()} windowKey="7d" onWindowChange={vi.fn()} />);

    expect(screen.getByText("Founder Analytics")).toBeInTheDocument();
    expect(screen.getByText("Durable: Supabase")).toBeInTheDocument();
    expect(screen.getByText("All app instances (Supabase-backed) — not host-local.")).toBeInTheDocument();

    // The old Events / Sessions / Anonymous / Accounts tiles are gone (2026-12-31): the corrected blocks replace them.
    expect(screen.queryByText("Anonymous users")).not.toBeInTheDocument();

    expect(screen.getByText("trade hub")).toBeInTheDocument();
    expect(screen.getByText("Trade Hub opened")).toBeInTheDocument();
    expect(screen.getByText("Pro page opens")).toBeInTheDocument();
    expect(screen.getByText("ValueError")).toBeInTheDocument();
  });

  it("flags a host-local-only report instead of implying it's the all-user total", () => {
    render(
      <FounderAnalyticsContent
        data={report({
          storage: {
            kind: "host_local_jsonl",
            file_name: "launch_analytics.jsonl",
            directory: "data",
            exists: true,
            size_bytes: 4096,
            writes_enabled: true,
            retention_days: 120,
            survives_render_deploy: false,
            multi_instance: "Each Render instance has its own disk file. Totals are not cluster-wide.",
            scope_label: "This host file only — Supabase not available; not all-user totals.",
          },
        })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );

    expect(screen.getByText("Host-local only")).toBeInTheDocument();
    expect(screen.getByText("This host file only — Supabase not available; not all-user totals.")).toBeInTheDocument();
  });

  it("calls onWindowChange when a different time window is selected", () => {
    const onWindowChange = vi.fn();
    render(<FounderAnalyticsContent data={report()} windowKey="7d" onWindowChange={onWindowChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Last 30 days" }));

    expect(onWindowChange).toHaveBeenCalledWith("30d");
  });

  it("shows an honest empty state instead of a blank section when there is no data", () => {
    render(
      <FounderAnalyticsContent
        data={report({ product_modules: [], decision_engagement: [], errors: {} })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );

    expect(screen.getByText("No feature-adoption events in this window.")).toBeInTheDocument();
    expect(screen.getByText("No events recorded in this window.")).toBeInTheDocument();
    expect(screen.getByText("No errors recorded in this window.")).toBeInTheDocument();
  });

  it("surfaces an unavailable-data notice when the backend reports one", () => {
    render(
      <FounderAnalyticsContent
        data={report({ unavailable: ["No analytics file on this host yet."] })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );

    expect(screen.getByText("No analytics file on this host yet.")).toBeInTheDocument();
  });

  it("shows ESPN import outcomes only when failures were recorded", () => {
    const { rerender } = render(<FounderAnalyticsContent data={report()} windowKey="7d" onWindowChange={vi.fn()} />);
    expect(screen.queryByTestId("espn-import-outcomes")).toBeNull();
    rerender(
      <FounderAnalyticsContent
        data={report({
          espn_import_outcomes: { espn_private: 3, espn_not_found: 1, espn_error: 0, total_failed: 4, private_pct: 75 },
        })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("espn-import-outcomes")).toHaveTextContent("private 3 (75%)");
  });
  it("shows an honest no-data state, then real beginner-path steps", () => {
    const { rerender } = render(
      <FounderAnalyticsContent
        data={report({ beginner_path: { has_data: false, window_users: 0, steps: [], note: "Nothing stored yet." } })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("beginner-path")).toHaveTextContent("No data yet. Nothing stored yet.");
    expect(screen.getByTestId("beginner-path")).not.toHaveTextContent("users ·");
    rerender(
      <FounderAnalyticsContent
        data={report({
          beginner_path: {
            has_data: true,
            window_users: 9,
            note: null,
            steps: [
              { step: "onboarded_new", label: "New to fantasy, onboarded", users: 6, ever_reached: 6, from_previous_pct: null },
              { step: "practice_started", label: "Practice season started", users: 3, ever_reached: 5, from_previous_pct: 50 },
            ],
          },
        })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("beginner-path")).toHaveTextContent("Practice season started");
    expect(screen.getByTestId("beginner-path")).toHaveTextContent("3 users · 50% of previous · reached 5");
  });
  it("shows the practice season funnel with the Start here split, and an honest empty state", () => {
    const step = (step: string, label: string, users: number, pct: number | null) => ({
      step, label, users, from_previous_pct: pct, from_started_pct: null,
    });
    const { rerender } = render(
      <FounderAnalyticsContent
        data={report({ practice_season_funnel: { has_data: false, window_users: 0, steps: [], split: {}, note: "None yet." } })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("practice-funnel")).toHaveTextContent("No data yet. None yet.");
    rerender(
      <FounderAnalyticsContent
        data={report({
          practice_season_funnel: {
            has_data: true,
            window_users: 4,
            note: null,
            steps: [step("started", "Started a practice season", 4, null), step("first_week_played", "Played the first week", 2, 50)],
            split: {
              start_here: {
                label: "Beginner Start here path",
                users: 2,
                steps: [step("started", "Started a practice season", 2, null), step("first_week_played", "Played the first week", 1, 50)],
              },
            },
          },
        })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("practice-funnel-all")).toHaveTextContent("2 users · 50% of previous");
    expect(screen.getByTestId("practice-funnel-start_here")).toHaveTextContent("Beginner Start here path (2)");
  });
});


describe("FounderAnalyticsContent corrected blocks", () => {
  const blocks = {
    audience: { windows: { dau: { unique_visitors: 3 }, wau: { unique_visitors: 7 }, mau: { unique_visitors: 20, registered_users: 5, guest_users: 9, engaged_users: 4, sessions: 31 } } },
    onboarding_conversion: {
      steps: [
        { step: "visit", label: "Visited (any event)", in_chain: true, persons: 20, pct_of_previous: null },
        { step: "import_completed", label: "Completed a league import", in_chain: true, persons: 6, pct_of_previous: 30 },
        { step: "signup_completed", label: "Completed sign-up", in_chain: false, persons: 5, pct_of_previous: null },
        { step: "first_league_view", label: "Viewed a league (Today / Game Plan)", in_chain: true, persons: 4, pct_of_previous: 66.7 },
      ],
      league_views: { persons: 7, by_platform: { web: 5, ios: 2, android: 0 } },
      auth_signups: { available: false, reason: "Auth could not be read", new_permanent_accounts: null },
      signups_any_order: { persons_total: 5, signed_up_before_import: 2, signed_up_after_import: 2, signed_up_never_imported: 1 },
      imports: { by_provider: { sleeper: { started_persons: 8, completed_persons: 6, failed_persons: 1, stranded_persons: 1, completion_pct_of_attempted: 75 } } },
      platforms: { web: { events: 90, persons: 15 }, ios: { events: 0, persons: 0 }, android: { events: 0, persons: 0 } },
    },
    data_freshness: { read_source: "supabase", overall: { age_seconds: 30 }, groups: { imports: { age_seconds: null } } },
  };

  it("shows audience, funnel with sign-up beside it, imports, freshness and platform split; a missing Auth read is Not available", () => {
    render(<FounderAnalyticsContent data={report(blocks as never)} windowKey="7d" onWindowChange={vi.fn()} />);
    expect(screen.getByText("3 / 7 / 20")).toBeInTheDocument();
    expect(screen.getByText("Viewed a league (Today / Game Plan)")).toBeInTheDocument();
    expect(screen.getByText("Completed sign-up (measured on its own)")).toBeInTheDocument();
    expect(screen.getByText("7 (5 / 2 / 0)")).toBeInTheDocument();
    expect(screen.getByText("Not available")).toBeInTheDocument();
    expect(screen.getByText("Durable log (all users)")).toBeInTheDocument();
    expect(screen.getAllByText("No events in this window").length).toBe(2);
  });

  it("a failed read shows Not available and none of the sections that would read as zero", () => {
    render(
      <FounderAnalyticsContent
        data={report({ available: false, event_count: null, partial_notes: ["Not available: the log could not be read."] } as never)}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );
    expect(screen.getByTestId("report-unavailable")).toBeInTheDocument();
    expect(screen.queryByText("Decision engagement")).not.toBeInTheDocument();
    expect(screen.queryByText("Errors")).not.toBeInTheDocument();
  });

  it("shows Not tracked and Not available instead of 0 in the count lists", () => {
    render(
      <FounderAnalyticsContent
        data={report({
          decision_engagement: [{ event: "first_game_plan_seen", label: "Game Plan seen", count: null, status: "not_tracked" }],
          premium: [{ event: "subscribed", label: "Subscribed", count: null, available: false }],
        })}
        windowKey="7d"
        onWindowChange={vi.fn()}
      />,
    );
    expect(screen.getByText("Not tracked")).toBeInTheDocument();
    expect(screen.getAllByText("Not available").length).toBeGreaterThan(0);
  });
});
