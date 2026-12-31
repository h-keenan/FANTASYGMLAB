import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PortfolioContent } from "./PortfolioContent";
import { PortfolioExposureView } from "./PortfolioExposureView";
import { nextStepHref } from "./NextSteps";
import { actionHref } from "./TodayOverview";
import { decisionHref } from "./TodayDoFirst";
import { api, type PortfolioExposurePlayer, type PortfolioExposureResponse, type PortfolioResponse } from "@/lib/api";
import { availableLeagueHref } from "@/lib/leaguePlatform";
import { EXPOSURE_PAGE_SIZE, exposureLeagueKey, exposureVisibleCount } from "@/lib/portfolioUnreadable";
import { heroPrimaryAction } from "@/lib/myTeamView";
import { resolveLineupView } from "@/lib/matchupView";
import { standingRecord } from "@/lib/leagueStandings";
import { restoreWithNotice, ARCHIVE_COPY } from "@/lib/archivedLeagues";

vi.mock("@/context/ValuationLensContext", () => ({
  useValuationLens: () => ({ lens: "Dynasty", setLens: () => {}, lensReady: true }),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: { ...actual.api, getPortfolioExposure: vi.fn(), restoreSavedLeague: vi.fn(), archiveSavedLeague: vi.fn(), removeSavedLeague: vi.fn() },
  };
});

const EMPTY_PORTFOLIO: PortfolioResponse = { ok: true, is_premium: true, lens: "Dynasty", leagues: [], failed_leagues: [], upsell: null };

describe("saved leagues unreadable (item 1)", () => {
  it("says the leagues could not be loaded, with Try again, never 'No saved leagues yet'", () => {
    const onRetryIndex = vi.fn();
    render(<PortfolioContent data={{ ...EMPTY_PORTFOLIO, reason: "saved_leagues_unavailable" }} onRetryIndex={onRetryIndex} />);
    expect(screen.queryByText("No saved leagues yet")).toBeNull();
    expect(screen.queryByText("Connect a league")).toBeNull();
    expect(screen.getByText(/could not be read just now/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetryIndex).toHaveBeenCalled();
  });

  it("still shows the empty state for a real empty account", () => {
    render(<PortfolioContent data={EMPTY_PORTFOLIO} />);
    expect(screen.getByText("No saved leagues yet")).toBeInTheDocument();
  });

  it("Exposure says so too, and Try again reads again", async () => {
    vi.mocked(api.getPortfolioExposure).mockReset().mockResolvedValue({ ok: true, is_premium: true, lens: "Dynasty", exposure: null, skipped_leagues: [], reason: "saved_leagues_unavailable", upsell: null } as PortfolioExposureResponse);
    render(<PortfolioExposureView />);
    expect(await screen.findByText(/could not be read just now/)).toBeInTheDocument();
    expect(screen.queryByText("Save a league to see your exposure.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.getPortfolioExposure).toHaveBeenCalledTimes(2));
  });
});

describe("Archive restore failure (item 4)", () => {
  it("a failed Restore is said in the Archived section and Restore stays", async () => {
    vi.mocked(api.restoreSavedLeague).mockReset().mockRejectedValue(new Error("down"));
    render(<PortfolioContent data={EMPTY_PORTFOLIO} archivedLeagues={[{ league_id: "9", league_name: "Old League" }]} />);
    fireEvent.click(screen.getByRole("button", { name: /Archived \(1\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "Restore Old League" }));
    expect(await screen.findByText(ARCHIVE_COPY.failed)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Restore Old League" })).toBeEnabled();
  });

  it("restoreWithNotice clears the notice, then reports a failure", async () => {
    const notes: Array<string | null> = [];
    expect(await restoreWithNotice(async () => false, "1", (m) => notes.push(m))).toBe(false);
    expect(notes).toEqual([null, ARCHIVE_COPY.failed]);
  });
});

function exposurePlayers(count: number): PortfolioExposurePlayer[] {
  return Array.from({ length: count }, (_, i) => ({
    player_id: String(i),
    name: `Player ${i}`,
    position: "RB",
    team: "ATL",
    leagues_owned: 1,
    league_names: ["Same Name", "Same Name"],
    leagues: [
      { league_id: "a", league_name: "Same Name", value: 1 },
      { league_id: "b", league_name: "Same Name", value: 1 },
    ],
    share_of_leagues: 0.5,
    value: 100 - i,
    share_of_value: 0.01,
  }));
}

function exposureResponse(count: number): PortfolioExposureResponse {
  return {
    ok: true,
    is_premium: true,
    lens: "Dynasty",
    upsell: null,
    skipped_leagues: [],
    reason: "",
    exposure: {
      league_count: 2,
      player_count: count,
      total_value: 0,
      players: exposurePlayers(count),
      by_position: [],
      concentration: { top_n: 5, top_share_of_value: 0.1, top_players: [] },
    },
  };
}

describe("Exposure paging, retry and keys (items 5 and 15)", () => {
  beforeEach(() => vi.mocked(api.getPortfolioExposure).mockReset());

  it("draws 60 rows and a Show more button reveals the rest", async () => {
    // By text: a role query names every button of 130 rows and runs past the time limit on a slow machine.
    const more = () => screen.queryByText(/Show more/)?.closest("button") ?? null;
    vi.mocked(api.getPortfolioExposure).mockResolvedValue(exposureResponse(130));
    render(<PortfolioExposureView />);
    await screen.findByText("Player 0");
    expect(screen.getAllByLabelText(/is in 1 of 2 leagues/)).toHaveLength(EXPOSURE_PAGE_SIZE);
    fireEvent.click(more()!);
    expect(screen.getAllByLabelText(/is in 1 of 2 leagues/)).toHaveLength(EXPOSURE_PAGE_SIZE * 2);
    fireEvent.click(more()!);
    expect(screen.getAllByLabelText(/is in 1 of 2 leagues/)).toHaveLength(130);
    expect(more()).toBeNull();
  });

  it("an error has a Try again button, and a new league type drops the old error", async () => {
    vi.mocked(api.getPortfolioExposure).mockRejectedValueOnce(new Error("x"));
    const { rerender } = render(<PortfolioExposureView lens="Dynasty" />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    vi.mocked(api.getPortfolioExposure).mockResolvedValue(exposureResponse(3));
    rerender(<PortfolioExposureView lens="Redraft" />);
    await screen.findByText("Player 0");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("two leagues with the same name keep distinct keys", () => {
    expect(exposureLeagueKey({ league_id: "a" }, 0)).not.toBe(exposureLeagueKey({ league_id: "b" }, 1));
    expect(exposureVisibleCount(130, 1)).toBe(120);
  });
});

describe("imported league links (item 6)", () => {
  it("nextStepHref is null for a page the league cannot open", () => {
    expect(nextStepHref("waivers", "espn:1:2026", "L")).toBeNull();
    expect(nextStepHref("trade-hub", "mfl:1:2026", "L")).toBeNull();
    expect(nextStepHref("trade-analyzer", "espn:1:2026", "L")).toBe("/trade-analyzer/espn%3A1%3A2026?name=L");
    expect(nextStepHref("waivers", "123", "L")).toBe("/waivers/123?name=L");
  });

  it("the My Team hero offers Grade a trade for an imported league", () => {
    const input = { lookAhead: false, needPosition: "RB", hasNeed: true };
    expect(heroPrimaryAction({ ...input, waiversOpen: true, tradeIdeasOpen: true, gradeOpen: true })?.step).toBe("waivers");
    expect(heroPrimaryAction({ ...input, waiversOpen: false, tradeIdeasOpen: false, gradeOpen: true })).toEqual({ step: "grade", label: "Grade a trade" });
  });

  it("every string link goes through one gate", () => {
    expect(availableLeagueHref("/waivers/espn%3A1%3A2026?name=L")).toBeNull();
    expect(availableLeagueHref("/my-team/espn%3A1%3A2026?name=L")).not.toBeNull();
    expect(availableLeagueHref("/waivers/123?name=L")).not.toBeNull();
    expect(availableLeagueHref(null)).toBeNull();
    expect(actionHref({ target: "gm_plan", label: "x" } as never, "espn:1:2026", "L", "/trade-hub/espn%3A1%3A2026")).toBeNull();
    const decision = { kind: "x", swaps: [], primary: { target: "waivers", label: "x" } } as never;
    expect(decisionHref(decision, "espn:1:2026", "L")).toBe("/my-team/espn%3A1%3A2026?name=L");
  });
});

describe("kickoff and records (items 7 and 14)", () => {
  it("Suggested or Actual follows kickoff until a choice is made", () => {
    expect(resolveLineupView(null, false)).toBe("suggested");
    expect(resolveLineupView(null, true)).toBe("actual");
    expect(resolveLineupView("suggested", true)).toBe("suggested");
  });

  it("a team with no record is N/A", () => {
    expect(standingRecord({ wins: null, losses: null, ties: null })).toBe("N/A");
    expect(standingRecord({ wins: 2, losses: 1, ties: 1 })).toBe("2-1-1");
  });
});
