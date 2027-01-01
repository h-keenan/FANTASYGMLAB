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

  it("says the projection is lowered only when his chance to play was applied", async () => {
    const withChance = { ...week, projection: { ...week.projection, availability: { applied: true, chance: 0.7, label: "Questionable" } } };
    vi.mocked(api.getPlayerSchedule).mockResolvedValue({ ok: true, team: "SF", weeks: [withChance] } as never);
    const { unmount } = render(<PlayerScheduleTab playerId="p1" />);
    expect(await screen.findByText("Lowered because he may not play.")).toBeInTheDocument();
    unmount();
    vi.mocked(api.getPlayerSchedule).mockResolvedValue({ ok: true, team: "SF", weeks: [week] } as never);
    render(<PlayerScheduleTab playerId="p1" />);
    await screen.findByText("12.4");
    expect(screen.queryByText("Lowered because he may not play.")).toBeNull();
  });
});
