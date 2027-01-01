import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AlertRow, AlertsFeed } from "./AlertsContent";
import type { AlertItem, AlertsResponse } from "@/lib/api";
import { api } from "@/lib/api";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const openPlayer = vi.hoisted(() => vi.fn());
vi.mock("@/context/PlayerQuickViewContext", () => ({ usePlayerQuickView: () => ({ openPlayer }) }));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      markAlertRead: vi.fn().mockResolvedValue({ ok: true }),
    },
  };
});

function alert(overrides: Partial<AlertItem>): AlertItem {
  return {
    title: "Test player ruled out for Week 7",
    link: "https://example.com/article",
    source: "Rotoworld",
    summary: "Will not play Sunday due to a hamstring injury.",
    published_ts: Date.now() / 1000 - 3600,
    event_type: "injury/status",
    speculative: false,
    alert_key: "key-1",
    read: false,
    matched_player: "Test Player",
    matched_player_id: "4046",
    matched_player_position: "RB",
    matched_player_team: "SF",
    matched_player_tier: "starter",
    relevance_reason: "On your roster",
    roster_relationship: "starter",
    ...overrides,
  };
}

const BASE_RESPONSE: AlertsResponse = {
  ok: true,
  reason: "",
  items: [alert({})],
};

describe("AlertsFeed", () => {
  it("an alert with no article opens the player it is about and counts as read", () => {
    vi.mocked(api.markAlertRead).mockClear();
    render(<AlertsFeed leagueId="L1" leagueName="League" data={{ ...BASE_RESPONSE, items: [alert({ link: null, alert_key: "no-link" })] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Test player ruled out for Week 7. Open Test Player" }));
    expect(openPlayer).toHaveBeenCalledWith(expect.objectContaining({ player_id: "4046", name: "Test Player" }));
    expect(api.markAlertRead).toHaveBeenCalledWith("L1", "no-link");
  });

  it("Mark all read reads every unread alert once, and then goes away", () => {
    vi.mocked(api.markAlertRead).mockClear();
    render(<AlertsFeed leagueId="L2" leagueName="League" data={{ ...BASE_RESPONSE, items: [alert({ alert_key: "a" }), alert({ alert_key: "b" }), alert({ alert_key: "c", read: true })] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }));
    expect(vi.mocked(api.markAlertRead).mock.calls.map((c) => c[1])).toEqual(["a", "b"]);
    expect(screen.queryByRole("button", { name: "Mark all read" })).toBeNull();
  });

  it("renders the grouped event type and the alert's headline/player identity", () => {
    const { container } = render(<AlertsFeed leagueId="league-1" leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);

    expect(screen.getByText("Injury / Status")).toBeInTheDocument();
    expect(screen.getByText("Test player ruled out for Week 7")).toBeInTheDocument();
    expect(screen.getByText("Test Player")).toBeInTheDocument();
    expect(screen.getByText("Starter")).toBeInTheDocument();
    expect(screen.getByText("Source: Rotoworld")).toBeInTheDocument();
    // coridian_, 2026-10-19 (screenshot): "why is there no player card on
    // these?"
    expect(container.querySelector('img[src*="4046.jpg"]')).toBeInTheDocument();
  });

  it("marks an alert read and calls the API when the row is opened", () => {
    render(<AlertsFeed leagueId="league-1" leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);

    fireEvent.click(screen.getByRole("link", { name: "Test player ruled out for Week 7" }));

    expect(api.markAlertRead).toHaveBeenCalledWith("league-1", "key-1");
  });

  // coridian_: "you need to be able to click on the players (needs to be
  // compact player card)" — tapping the player chip must not also fire the
  // row's own open/read-marking handler underneath it.
  it("tapping the player chip does not also mark the alert as read", () => {
    render(<AlertsFeed leagueId="league-1" leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);

    fireEvent.click(screen.getByRole("button", { name: /Test Player/ }));

    expect(api.markAlertRead).not.toHaveBeenCalled();
  });

  it("shows the read state right away and keeps an unsynced read across a reload", async () => {
    window.localStorage.clear();
    vi.mocked(api.markAlertRead).mockClear();
    vi.mocked(api.markAlertRead).mockResolvedValueOnce({ ok: false });
    const first = render(
      <AlertsFeed leagueId="league-1" leagueName="Dynasty Overlords" data={BASE_RESPONSE} userId="user-1" />,
    );
    expect(screen.getByLabelText("Unread")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Test player ruled out for Week 7" }));
    expect(screen.queryByLabelText("Unread")).not.toBeInTheDocument();
    await vi.waitFor(() => expect(api.markAlertRead).toHaveBeenCalledTimes(1));
    first.unmount();

    // Server still says unread (the write didn't land): this browser keeps
    // showing it read and re-sends the read.
    vi.mocked(api.markAlertRead).mockResolvedValue({ ok: true });
    render(<AlertsFeed leagueId="league-1" leagueName="Dynasty Overlords" data={BASE_RESPONSE} userId="user-1" />);
    expect(screen.queryByLabelText("Unread")).not.toBeInTheDocument();
    await vi.waitFor(() => expect(api.markAlertRead).toHaveBeenCalledTimes(2));
    window.localStorage.clear();
  });

  it("shows the unconfirmed badge for speculative alerts", () => {
    render(
      <AlertsFeed
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        data={{ ok: true, reason: "", items: [alert({ speculative: true })] }}
      />,
    );

    expect(screen.getByText("Unconfirmed / speculative")).toBeInTheDocument();
  });

  it("shows the empty state when there are no alerts", () => {
    render(<AlertsFeed leagueId="league-1" leagueName="Dynasty Overlords" data={{ ok: true, reason: "", items: [] }} />);

    expect(screen.getByText("All quiet. No relevant news for your roster right now.")).toBeInTheDocument();
  });

  it("shows the not-ready message instead of the feed when reason is set", () => {
    render(
      <AlertsFeed
        leagueId="league-1"
        leagueName="Dynasty Overlords"
        data={{ ok: true, reason: "not_a_member_of_league", items: [] }}
      />,
    );

    expect(screen.getByText(/Alerts needs to know which players are yours/)).toBeInTheDocument();
    expect(screen.getByTestId("empty-state")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect a league" })).toBeInTheDocument();
  });

  it("links the weekly roundup pointer card to News > My League > Roundup for that week", () => {
    render(
      <AlertsFeed
        leagueId="L 1"
        leagueName="My League"
        data={{ ...BASE_RESPONSE, roundup_notice: { week: 9, title: "Your week 9 roundup is ready", body: "See what you left on the bench." } }}
      />,
    );
    expect(screen.getByText("Your week 9 roundup is ready")).toBeTruthy();
    expect(screen.getByTestId("roundup-notice").getAttribute("href")).toBe(
      "/news?tab=league&league=L+1&name=My+League&recaps=roundup&week=9",
    );
  });

  it("shows no roundup card when the feed has none", () => {
    render(<AlertsFeed leagueId="L1" leagueName="My League" data={BASE_RESPONSE} />);
    expect(screen.queryByTestId("roundup-notice")).toBeNull();
  });
});

describe("a Fantasy Sim league alert", () => {
  it("opens its own page in place, marks itself read on tap, and has no player chip", () => {
    const onOpen = vi.fn();
    const sim = alert({
      title: "You got a trade offer",
      link: "/sim-leagues/S1/trades",
      source: "Fantasy Sim leagues",
      event_type: "league",
      matched_player: null,
      matched_player_id: null,
      roster_relationship: null,
      sim_screen: "SimLeagueTrades",
      sim_params: { id: "S1" },
    });
    render(<AlertRow alert={sim} onOpen={onOpen} />);
    const link = screen.getByRole("link", { name: "You got a trade offer" });
    expect(link).toHaveAttribute("href", "/sim-leagues/S1/trades");
    expect(link).not.toHaveAttribute("target");
    fireEvent.click(link);
    expect(onOpen).toHaveBeenCalledWith(sim);
  });
});
