import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NewsContent } from "./NewsContent";
import type { AlertsResponse, NewsItem, NewsResponse } from "@/lib/api";

// A real Date.now()-relative published_ts ("1 hour ago") plus the
// component's own default `nowMs` (also real Date.now(), see
// groupNewsByDate) made every assertion of "Today" genuinely flaky right
// around midnight UTC — CI runs in UTC, and "1 hour ago" crosses into
// yesterday for roughly the first hour of every day. Pinning the clock
// mid-day, far from any boundary, makes every item below deterministically
// "Today" regardless of when the suite actually runs.
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-06-15T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

function newsItem(overrides: Partial<NewsItem>): NewsItem {
  return {
    title: "Star RB (knee) questionable for Sunday",
    link: "https://example.com/injury-1",
    source: "ESPN",
    summary: "The team's RB1 was limited in practice with a knee issue.",
    published_ts: Date.now() / 1000 - 3600,
    event_type: "injury/status",
    speculative: false,
    ...overrides,
  };
}

describe("NewsContent", () => {
  it("renders the page header and a grouped event-type card", () => {
    const data: NewsResponse = { ok: true, items: [newsItem({})] };
    render(<NewsContent data={data} />);

    expect(screen.getByRole("heading", { name: "News" })).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
    // Sentence-case event label, an amber (never red) injury tag, and source + relative time as the anchor line.
    const tag = screen.getByText("Injury");
    expect(tag).toBeInTheDocument();
    expect(tag.getAttribute("style")).toContain("--color-warning");
    expect(tag.getAttribute("style")).not.toContain("--color-danger");
    expect(screen.getByText("Star RB (knee) questionable for Sunday")).toBeInTheDocument();
    expect(screen.getByText("ESPN · 1h ago")).toBeInTheDocument();
  });

  it("shows the matched player's photo when the item resolved to one player", () => {
    const data: NewsResponse = {
      ok: true,
      items: [
        newsItem({
          matched_player: "Justin Jefferson",
          matched_player_id: "6794",
          matched_player_position: "WR",
          matched_player_team: "MIN",
        }),
      ],
    };
    const { container } = render(<NewsContent data={data} />);

    // The row is the photo plus the headline; the player's name is in the headline, not repeated as a chip.
    // coridian_, 2026-10-19 (screenshot, same gap on Alerts): "why is
    // there no player card on these?"
    expect(container.querySelector('img[src*="6794.jpg"]')).toBeInTheDocument();
  });

  it("shows both overlapped photos for a two-player item", () => {
    const data: NewsResponse = {
      ok: true,
      items: [
        newsItem({
          title: "Davante Adams and DeAndre Hopkins swap teams in trade",
          event_type: "transaction",
          matched_players: [
            { matched_player: "Davante Adams", matched_player_id: "2133", matched_player_position: "WR", matched_player_team: "LAR" },
            { matched_player: "DeAndre Hopkins", matched_player_id: "1426", matched_player_position: "WR" },
          ],
        }),
      ],
    };
    const { container } = render(<NewsContent data={data} />);

    expect(container.querySelector('img[src*="2133.jpg"]')).toBeInTheDocument();
    expect(container.querySelector('img[src*="1426.jpg"]')).toBeInTheDocument();
    expect(screen.getByText("Roster move")).toBeInTheDocument();
  });

  it("renders no identity row for a team-level story with no matched player", () => {
    const data: NewsResponse = {
      ok: true,
      items: [newsItem({ title: "Team fires offensive coordinator after bye week", matched_player: undefined })],
    };
    render(<NewsContent data={data} />);

    expect(screen.getByText("Team fires offensive coordinator after bye week")).toBeInTheDocument();
    expect(screen.queryByText("WR")).not.toBeInTheDocument();
    expect(screen.getByTestId("news-story").querySelector("img")).toBeNull();
  });

  it("shows headline and summary in full, never clamped", () => {
    const long = "A very long headline that would have been cut off after two lines in the old feed " + "and keeps going ".repeat(10).trim();
    const longSummary = "A long summary that used to stop at three lines. " + "More detail follows here. ".repeat(12).trim();
    const data: NewsResponse = { ok: true, items: [newsItem({ title: long, summary: longSummary })] };
    const { container } = render(<NewsContent data={data} />);
    expect(screen.getByText(long)).toBeInTheDocument();
    expect(screen.getByText(longSummary)).toBeInTheDocument();
    expect(container.querySelector("[class*='line-clamp'], [style*='-webkit-line-clamp']")).toBeNull();
  });

  it("lists also-reported-by sources in the anchor line", () => {
    const data: NewsResponse = {
      ok: true,
      items: [newsItem({ also_reported_by: [{ source: "Rotoworld", link: null }, { source: "The Athletic", link: null }] })],
    };
    render(<NewsContent data={data} />);
    expect(screen.getByText("ESPN · 1h ago · also reported by Rotoworld, The Athletic")).toBeInTheDocument();
  });

  it("shows the unconfirmed/speculative badge", () => {
    const data: NewsResponse = { ok: true, items: [newsItem({ speculative: true })] };
    render(<NewsContent data={data} />);

    expect(screen.getByText("Unconfirmed")).toBeInTheDocument();
  });

  it("groups items by date bucket before event type", () => {
    const now = new Date();
    // Noon yesterday is unambiguously within [startOfYesterday, startOfToday)
    // regardless of what time of day the test itself runs at.
    const yesterdayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0).getTime() / 1000;
    const data: NewsResponse = {
      ok: true,
      items: [
        newsItem({ title: "Today's injury update", published_ts: Date.now() / 1000 - 60, event_type: "injury/status" }),
        newsItem({
          title: "Yesterday's trade",
          link: "https://example.com/trade-1",
          published_ts: yesterdayNoon,
          event_type: "transaction",
        }),
      ],
    };
    render(<NewsContent data={data} />);

    expect(screen.getByText("Today")).toBeInTheDocument();
    expect(screen.getByText("Yesterday")).toBeInTheDocument();
  });

  it("shows the empty state when there are no items", () => {
    const data: NewsResponse = { ok: true, items: [] };
    render(<NewsContent data={data} />);

    expect(screen.getByText(/No news right now/)).toBeInTheDocument();
  });

  it("explains a cold start instead of a bare empty page", () => {
    const data: NewsResponse = {
      ok: true,
      items: [],
      status: { state: "warming_up", last_updated_ts: 0, message: "News is loading for the first time." },
    };
    render(<NewsContent data={data} />);

    expect(screen.getByText(/News is warming up/)).toBeInTheDocument();
    expect(screen.getByText(/loading for the first time/)).toBeInTheDocument();
  });

  it("roster first: a hero for your player with what it means, the league feed below, and the strip", () => {
    const data: NewsResponse = { ok: true, items: [newsItem({ title: "Backup QB signs", link: "https://example.com/g" })] };
    const alerts: AlertsResponse = {
      ok: true,
      reason: "",
      items: [
        { ...newsItem({ title: "Gibbs expects 22 touches", summary: null, event_type: "role/depth chart", link: "https://example.com/a" }), alert_key: "k1", read: false, matched_player: "Jahmyr Gibbs", matched_player_id: "9", matched_player_position: "RB", matched_player_team: "DET", matched_player_tier: null, relevance_reason: null, roster_relationship: "starter" as const },
      ],
    };
    render(<NewsContent data={data} alerts={alerts} />);
    const hero = screen.getByTestId("news-hero");
    expect(hero).toHaveTextContent("On your roster");
    expect(hero).toHaveTextContent("J. Gibbs");
    expect(hero).toHaveTextContent("RB · DET");
    expect(hero).toHaveTextContent("Gibbs expects 22 touches");
    expect(hero).toHaveTextContent("Good news for a starter. Keep him in your lineup.");
    expect(screen.getByText("1 affect your lineup")).toBeInTheDocument();
    expect(screen.getByTestId("news-strip")).toBeInTheDocument();
    expect(screen.getByText("Backup QB signs")).toBeInTheDocument();
  });

  it("without roster news there is no hero and no On your roster label", () => {
    const data: NewsResponse = { ok: true, items: [newsItem({})] };
    render(<NewsContent data={data} />);
    expect(screen.queryByTestId("news-hero")).toBeNull();
    expect(screen.queryByText("On your roster")).toBeNull();
  });

  it("one title row with the News type select, and NFL / My league as a segmented control", () => {
    const data: NewsResponse = { ok: true, items: [newsItem({})] };
    render(<NewsContent data={data} />);
    const row = screen.getByTestId("news-controls");
    expect(within(row).getByRole("heading", { name: "News" })).toBeInTheDocument();
    expect(screen.getByTestId("news-filter")).toBeInTheDocument();
    expect(within(screen.getByTestId("news-section-select")).getAllByRole("tab").map((t) => t.textContent)).toEqual(["NFL", "My league"]);
  });
});
