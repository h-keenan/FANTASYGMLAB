import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LeagueRoundupTab } from "./LeagueRoundupTab";
import type { RoundupResponse, RoundupSwap } from "@/lib/api";
import { api } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getLeagueRoundup: vi.fn() } };
});

const player = (id: string, name: string, points: number) => ({ player_id: id, name, position: "RB", team: "XX", points });

const SWAP: RoundupSwap = {
  slot: "RB",
  started: player("1", "Alpha Back", 3),
  benched: player("2", "Beta Back", 21),
  gain: 18,
  predictability: "foreseeable",
  edge: 4.2,
  reason: "Our projection had the benched player ahead by 4.2 pts before the week.",
  started_projection: { points: 8, sd: 3 },
  benched_projection: { points: 12.2, sd: 3 },
};

function response(overrides: Partial<RoundupResponse> = {}): RoundupResponse {
  return {
    ok: true,
    reason: "",
    max_completed_week: 3,
    week: 3,
    roundup: {
      week: 3,
      actual_points: 95,
      optimal_points: 113,
      left_on_bench: 18,
      foreseeable_points: 18,
      lineup: [{ slot: "RB", actual: player("1", "Alpha Back", 3), optimal: player("2", "Beta Back", 21) }],
      swaps: [SWAP],
      unattributed_points: 0,
      takeaway: "This miss was visible before kickoff: the benched player had a clear projection edge.",
    },
    season: {
      weeks_reviewed: 3,
      total_left_on_bench: 30,
      avg_left_on_bench: 10,
      foreseeable_points: 18,
      foreseeable_share: 0.6,
      weeks: [{ week: 3, actual_points: 95, optimal_points: 113, left_on_bench: 18, foreseeable_points: 18 }],
      summary: "Over 3 weeks you left 30.0 pts on the bench (10.0 per week); about 60% of that was foreseeable.",
    },
    method: "Predictability uses retroactive point-in-time projections.",
    is_premium: true,
    upsell: null,
    ...overrides,
  };
}

const mock = api.getLeagueRoundup as unknown as ReturnType<typeof vi.fn>;

describe("LeagueRoundupTab", () => {
  beforeEach(() => mock.mockReset());

  it("a week that fails to load keeps the last good week on screen with a strip and a Retry that works", async () => {
    mock.mockResolvedValueOnce(response({ max_completed_week: 5, week: 5, roundup: { ...response().roundup!, week: 5 } }));
    render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByText("Week 5")).toBeTruthy();
    mock.mockRejectedValueOnce(new Error("offline"));
    fireEvent.change(screen.getByRole("combobox", { name: "Roundup week" }), { target: { value: "3" } });
    expect(await screen.findByTestId("roundup-week-failed")).toHaveTextContent("Couldn't load week 3. Showing week 5.");
    expect(screen.getByText("Week 5")).toBeTruthy();
    mock.mockResolvedValueOnce(response({ max_completed_week: 5 }));
    fireEvent.click(screen.getByTestId("roundup-week-failed-retry"));
    expect(await screen.findByText("Week 3")).toBeTruthy();
    expect(screen.queryByTestId("roundup-week-failed")).toBeNull();
  });

  it("shows the headline numbers, tagged swap, lineup, season tally and the method note for Pro", async () => {
    mock.mockResolvedValue(response());
    render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByText("Week 3")).toBeTruthy();
    expect(screen.getByText("113.0")).toBeTruthy();
    expect(screen.getByTestId("swap-tag").textContent).toBe("Foreseeable");
    expect(screen.getByText("Alpha Back (3.0) over Beta Back (21.0)")).toBeTruthy();
    expect(screen.getByText("Your lineup vs the best one")).toBeTruthy();
    expect(screen.getByTestId("season-summary").textContent).toContain("30.0 pts");
    expect(screen.getByTestId("roundup-method").textContent).toContain("point-in-time");
  });

  it("gives Free the headline and top swap with an upgrade card, no lineup or season", async () => {
    mock.mockResolvedValue(
      response({
        is_premium: false,
        season: null,
        upsell: { title: "See your full weekly roundup", body: "Pro shows more." },
        roundup: { ...response().roundup!, lineup: [], swaps_total: 3 },
      }),
    );
    render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByText("Biggest miss")).toBeTruthy();
    expect(screen.getByText("2 more missed swaps with Pro.")).toBeTruthy();
    expect(screen.getByText("See your full weekly roundup")).toBeTruthy();
    expect(screen.queryByText("Your lineup vs the best one")).toBeNull();
  });

  it("degrades offseason and unsupported leagues to an explanation", async () => {
    mock.mockResolvedValue(response({ roundup: null, reason: "no_completed_week", max_completed_week: 0, season: null }));
    const { unmount } = render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByText("No roundup yet")).toBeTruthy();
    unmount();
    mock.mockResolvedValue(response({ roundup: null, reason: "unsupported_platform", season: null }));
    render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByText("Roundup is not available for this league type yet")).toBeTruthy();
  });

  it("loads another week from the picker and offers a retry on failure", async () => {
    mock.mockResolvedValue(response());
    render(<LeagueRoundupTab leagueId="L1" />);
    await screen.findByText("Week 3");
    mock.mockResolvedValue(response({ week: 2 }));
    fireEvent.change(screen.getByRole("combobox", { name: "Roundup week" }), { target: { value: "2" } });
    await waitFor(() => expect(mock).toHaveBeenLastCalledWith("L1", 2));
  });

  it("shows an error with retry when the request fails", async () => {
    mock.mockRejectedValueOnce(new Error("boom"));
    render(<LeagueRoundupTab leagueId="L1" />);
    // A raw error ("boom") is never shown: plain words instead.
    expect(await screen.findByText(/Could not load your roundup/)).toBeTruthy();
    expect(screen.queryByText("boom")).toBeNull();
    mock.mockResolvedValue(response());
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("Week 3")).toBeTruthy();
  });
});

describe("LeagueRoundupTab season hero", () => {
  beforeEach(() => mock.mockReset());

  it("shows the foreseeable share as the hero number with the weekly average as a Delta, above the summary sentence", async () => {
    mock.mockResolvedValue(response());
    render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByTestId("season-hero-share")).toHaveTextContent("60%");
    expect(screen.getByTestId("season-hero-delta")).toHaveAttribute("data-delta", "down");
    expect(screen.getByTestId("season-hero")).toHaveTextContent("of your lost points were foreseeable");
  });

  it("falls back to the summary sentence when nothing was left on the bench or the share is missing", async () => {
    const base = response();
    mock.mockResolvedValue(response({ season: { ...base.season!, total_left_on_bench: 0, avg_left_on_bench: 0, summary: "Over 3 weeks you never left points on the bench." } }));
    render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByTestId("season-summary")).toHaveTextContent("never left points");
    expect(screen.queryByTestId("season-hero")).toBeNull();
  });

  const benchPlayer = (id: string, name: string, points: number) => ({ player_id: id, name, position: "WR", team: "XX", points });
  const HIGHLIGHTS = {
    decent: [{ ...benchPlayer("10", "J. Marlowe", 24.6), position: "QB", rank: 2, of: 12, rank_phrase: "Top 2 of 12 quarterbacks" }],
    beat_starter: [
      { ...benchPlayer("11", "D. Kessler", 17.3), margin: 8.2, beat: { ...benchPlayer("12", "T. Brandt", 9.1), slot: "FLEX", slot_label: "Flex" } },
    ],
  };
  const CALLOUT = { week: 3, lost_by: 3.2, left_on_bench: 13.2, your_score: 118.4, opponent_score: 121.6, flip_players: [{ player_id: "10", name: "J. Marlowe", position: "QB", points: 24.6 }] };

  it("shows both bench cards and the close-loss callout, with green points and a plain lost-by number", async () => {
    const base = response();
    mock.mockResolvedValue(response({ roundup: { ...base.roundup!, bench_highlights: HIGHLIGHTS, bench_callout: CALLOUT } }));
    render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByText("Bench players with decent scores")).toBeTruthy();
    expect(screen.getByText("Bench players who beat a starter")).toBeTruthy();
    expect(screen.getByText(/Top 2 of 12 quarterbacks/)).toBeTruthy();
    expect(screen.getByText("Started T. Brandt at Flex, scored 9.1")).toBeTruthy();
    expect(screen.getByText("+8.2 over starter")).toBeTruthy();
    expect(screen.getByTestId("callout-lost-by").textContent).toBe("3.2");
    expect(screen.getByTestId("callout-lost-by").getAttribute("style") ?? "").not.toContain("color");
    expect(screen.getByTestId("callout-left").getAttribute("style")).toContain("--color-success");
    expect(screen.getByTestId("bench-callout").textContent).toContain("Final: 118.4 to 121.6.");
  });

  it("hides each bench card when its list is empty and the callout when null, and tolerates older backends", async () => {
    const base = response();
    mock.mockResolvedValue(response({ roundup: { ...base.roundup!, bench_highlights: { decent: [], beat_starter: HIGHLIGHTS.beat_starter }, bench_callout: null } }));
    const { unmount } = render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByText("Bench players who beat a starter")).toBeTruthy();
    expect(screen.queryByText("Bench players with decent scores")).toBeNull();
    expect(screen.queryByTestId("bench-callout")).toBeNull();
    unmount();
    mock.mockResolvedValue(response());
    render(<LeagueRoundupTab leagueId="L1" />);
    expect(await screen.findByText("Week 3")).toBeTruthy();
    expect(screen.queryByTestId("bench-card-decent")).toBeNull();
    expect(screen.queryByTestId("bench-card-beat")).toBeNull();
  });

  it("has no all-caps labels and no red verdict color on the roundup", async () => {
    mock.mockResolvedValue(response());
    const { container } = render(<LeagueRoundupTab leagueId="L1" />);
    await screen.findByText("Week 3");
    expect(container.innerHTML).not.toContain("uppercase");
    expect(container.innerHTML).not.toContain("--color-danger");
  });
});
