import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PlayerScheduleTab } from "./PlayerScheduleTab";
import { api } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getPlayerSchedule: vi.fn() } };
});

const week = {
  week: 9, opponent: "DAL", is_home: true, spread_line: null, total_line: null, played: false, team_score: null,
  opponent_score: null, bye: false, opponent_defense_tier: null,
  projection: { status: "ok", point_estimate: 12.4, low: 1, high: 2, confidence: "high", opponent: "DAL" },
};

describe("PlayerScheduleTab", () => {
  beforeEach(() => vi.mocked(api.getPlayerSchedule).mockReset());

  it("reads the league's scoring and labels the projection plainly", async () => {
    vi.mocked(api.getPlayerSchedule).mockResolvedValue({ ok: true, team: "SF", scoring: "league", weeks: [week] } as never);
    render(<PlayerScheduleTab playerId="p1" leagueId="L1" />);
    expect(await screen.findByText("12.4")).toBeInTheDocument();
    expect(screen.getByText("Proj")).toBeInTheDocument();
    expect(api.getPlayerSchedule).toHaveBeenCalledWith("p1", "L1");
  });

  it("says PPR when no league scoring came back", async () => {
    vi.mocked(api.getPlayerSchedule).mockResolvedValue({ ok: true, team: "SF", weeks: [week] } as never);
    render(<PlayerScheduleTab playerId="p1" />);
    await waitFor(() => expect(screen.getByText("PPR proj")).toBeInTheDocument());
  });
});
