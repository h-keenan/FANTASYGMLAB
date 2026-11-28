import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DashboardAlerts } from "./DashboardAlerts";
import type { AlertItem, AlertsResponse, BriefingItem } from "@/lib/api";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

function alert(key: string, over: Partial<AlertItem> = {}): AlertItem {
  return {
    title: `Alert ${key}`,
    link: null,
    source: "",
    summary: "",
    published_ts: Date.now() / 1000,
    event_type: "injury/status",
    speculative: false,
    alert_key: key,
    read: false,
    matched_player: `Player ${key}`,
    matched_player_id: `p-${key}`,
    matched_player_position: "RB",
    matched_player_team: "SF",
    matched_player_tier: "starter",
    relevance_reason: "",
    roster_relationship: "starter",
    ...over,
  } as AlertItem;
}

const feed = (items: AlertItem[]): AlertsResponse => ({ ok: true, reason: "", items });

// The News row on Today owns the newest-item line and its one action (DashboardContent.test.tsx); this panel is "all alerts".
describe("DashboardAlerts (the full feed behind the News row)", () => {
  it("lists every alert about the roster", () => {
    render(<DashboardAlerts leagueId="L1" leagueName="League" userId="u1" data={feed([alert("a"), alert("b", { read: true })])} />);
    const panel = screen.getByTestId("dashboard-alerts");
    expect(panel).toHaveTextContent("Alert a");
    expect(panel).toHaveTextContent("Alert b");
  });

  it("folds the watchlist in above the feed", async () => {
    const watch = [{ category: "watch", headline: "Watchlist: D. Mason", reason: "Now a free agent", destination: "waivers", route_player_id: "p3", route_player_name: "D. Mason", route_player_position: "WR", route_player_team: "SF", route_player_tier: "starter", mentioned_players: [], recommendation_id: "w1" }] as unknown as BriefingItem[];
    render(<DashboardAlerts leagueId="L1" leagueName="League" userId="u1" data={feed([alert("a")])} watchItems={watch} />);
    expect(await screen.findByTestId("watchlist-alerts")).toBeInTheDocument();
  });
});
