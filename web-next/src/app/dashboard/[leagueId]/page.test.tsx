import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import DashboardPage from "./page";
import { useAuth } from "@/context/AuthContext";
import { api, ApiError, type DashboardResponse, type LeagueTeamRankingsResponse } from "@/lib/api";
import { readTodaySnapshot, resetTodaySnapshotPending, writeTodaySnapshot } from "@/lib/todaySnapshot";
import { LEAGUE_GONE_TITLE } from "@/lib/badDayCopy";
import { deferred, mockLeagueType, renderWithLens, signedIn } from "@/lib/pageFetchTestKit";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));

const router = { replace: vi.fn(), push: vi.fn() };
const params = { leagueId: "league-1" };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useParams: () => params,
  useSearchParams: () => new URLSearchParams("name=My League"),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: { ...actual.api, getDashboard: vi.fn(), getTeamRankings: vi.fn(), getLeague: vi.fn(), getLeagueSettingsCheck: vi.fn() },
  };
});

// The page's job here is fetching; render a marker that shows what it handed down.
vi.mock("@/components/DashboardContent", () => ({
  DashboardContent: ({ teamRankings, lastKnown, data, belowFoldOpen }: { teamRankings?: Promise<unknown>; lastKnown?: unknown; data?: { marker?: string }; belowFoldOpen?: boolean }) => (
    <div
      data-testid="dashboard-content"
      data-has-rankings={String(Boolean(teamRankings))}
      data-last-known={String(Boolean(lastKnown))}
      data-marker={data?.marker ?? ""}
      data-below-fold={String(belowFoldOpen)}
    />
  ),
}));

const dashboard = { items: [], entitlement: { hidden_count: 0 } } as unknown as DashboardResponse;
const rankings = { ok: true, teams: [] } as unknown as LeagueTeamRankingsResponse;

beforeEach(() => {
  vi.clearAllMocks();
  params.leagueId = "league-1";
  vi.mocked(api.getLeagueSettingsCheck).mockResolvedValue(null);
  window.localStorage.clear();
  resetTodaySnapshotPending();
  vi.mocked(useAuth).mockReturnValue(signedIn);
});

describe("DashboardPage league settings check", () => {
  beforeEach(() => {
    mockLeagueType(2);
    vi.mocked(api.getDashboard).mockResolvedValue(dashboard);
    vi.mocked(api.getTeamRankings).mockResolvedValue(rankings);
  });

  it("never asks or waits for a Sleeper league", async () => {
    vi.mocked(api.getLeagueSettingsCheck).mockReturnValue(deferred<never>().promise);
    renderWithLens(<DashboardPage />);
    await screen.findByTestId("dashboard-content");
    expect(api.getLeagueSettingsCheck).not.toHaveBeenCalled();
  });

  it("holds an imported league's first paint until the check has landed", async () => {
    params.leagueId = "mfl:10015:2026";
    const check = deferred<null>();
    vi.mocked(api.getLeagueSettingsCheck).mockReturnValue(check.promise);
    renderWithLens(<DashboardPage />);
    await waitFor(() => expect(api.getLeagueSettingsCheck).toHaveBeenCalledWith("mfl:10015:2026"));
    await waitFor(() => expect(api.getDashboard).toHaveBeenCalled());
    expect(screen.queryByTestId("dashboard-content")).toBeNull();
    await act(async () => check.resolve(null));
    expect(await screen.findByTestId("dashboard-content")).toBeInTheDocument();
  });
});

describe("DashboardPage fetch order", () => {
  it("starts the Dashboard and team-rankings requests together, before either resolves", async () => {
    mockLeagueType(2);
    const dash = deferred<DashboardResponse>();
    const ranks = deferred<LeagueTeamRankingsResponse>();
    vi.mocked(api.getDashboard).mockReturnValue(dash.promise);
    vi.mocked(api.getTeamRankings).mockReturnValue(ranks.promise);

    renderWithLens(<DashboardPage />);

    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(1));
    // Neither request has resolved, and the second one is already out.
    expect(api.getTeamRankings).toHaveBeenCalledTimes(1);
    expect(api.getTeamRankings).toHaveBeenCalledWith("league-1", "Dynasty");
    expect(api.getDashboard).toHaveBeenCalledWith("league-1", "Dynasty", { deferTradeIdeas: true });

    await act(async () => {
      dash.resolve(dashboard);
      ranks.resolve(rankings);
    });
    expect(await screen.findByTestId("dashboard-content")).toHaveAttribute("data-has-rankings", "true");
  });

  it("first visit to a redraft league: the speculative Dynasty fetch is replaced by a Non-Dynasty one", async () => {
    mockLeagueType(0);
    vi.mocked(api.getDashboard).mockResolvedValue(dashboard);
    vi.mocked(api.getTeamRankings).mockResolvedValue(rankings);

    renderWithLens(<DashboardPage />);

    await screen.findByTestId("dashboard-content");
    // Not gated on detection: one speculative Dynasty request, then the corrected one (a remembered type needs only one).
    expect(api.getDashboard).toHaveBeenCalledTimes(2);
    expect(api.getDashboard).toHaveBeenLastCalledWith("league-1", "Non-Dynasty", { deferTradeIdeas: true });
    expect(api.getTeamRankings).toHaveBeenCalledTimes(2);
    expect(api.getTeamRankings).toHaveBeenLastCalledWith("league-1", "Non-Dynasty");
  });

  it("does not wait for league detection when an earlier visit remembered the type", async () => {
    window.localStorage.setItem("fgl.detectedLens.v1", JSON.stringify({ "league-1": "Non-Dynasty" }));
    vi.mocked(api.getLeague).mockReturnValue(deferred<never>().promise); // detection never answers
    vi.mocked(api.getDashboard).mockResolvedValue(dashboard);
    vi.mocked(api.getTeamRankings).mockResolvedValue(rankings);

    renderWithLens(<DashboardPage />);

    await screen.findByTestId("dashboard-content");
    expect(api.getDashboard).toHaveBeenCalledTimes(1);
    expect(api.getDashboard).toHaveBeenCalledWith("league-1", "Non-Dynasty", { deferTradeIdeas: true });
  });

  it("paints the deferred first pass, then swaps in the full response", async () => {
    mockLeagueType(2);
    const full = deferred<DashboardResponse>();
    const firstPass = { ...dashboard, quiet: false, items: [{}], trade_ideas_deferred: true } as unknown as DashboardResponse;
    vi.mocked(api.getDashboard).mockResolvedValueOnce(firstPass).mockReturnValueOnce(full.promise);
    vi.mocked(api.getTeamRankings).mockResolvedValue(rankings);

    renderWithLens(<DashboardPage />);

    await screen.findByTestId("dashboard-content");
    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(2));
    expect(api.getDashboard).toHaveBeenNthCalledWith(1, "league-1", "Dynasty", { deferTradeIdeas: true });
    expect(api.getDashboard).toHaveBeenNthCalledWith(2, "league-1", "Dynasty");
    await act(async () => full.resolve(dashboard));
    expect(screen.getByTestId("dashboard-content")).toBeInTheDocument();
  });

  it("paints an empty deferred first pass right away (trade row stays reserved)", async () => {
    mockLeagueType(2);
    const full = deferred<DashboardResponse>();
    const firstPass = { ...dashboard, quiet: true, items: [], trade_ideas_deferred: true } as unknown as DashboardResponse;
    vi.mocked(api.getDashboard).mockResolvedValueOnce(firstPass).mockReturnValueOnce(full.promise);
    vi.mocked(api.getTeamRankings).mockResolvedValue(rankings);

    renderWithLens(<DashboardPage />);

    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("dashboard-content")).toBeInTheDocument();
    await act(async () => full.resolve(dashboard));
    expect(screen.getByTestId("dashboard-content")).toBeInTheDocument();
  });
});

describe("DashboardPage below-the-fold gate", () => {
  const firstPass = { ...dashboard, quiet: false, items: [{}], trade_ideas_deferred: true } as unknown as DashboardResponse;

  it("stays closed while the full pass runs, opens when it lands", async () => {
    mockLeagueType(2);
    const full = deferred<DashboardResponse>();
    vi.mocked(api.getDashboard).mockResolvedValueOnce(firstPass).mockReturnValueOnce(full.promise);
    vi.mocked(api.getTeamRankings).mockResolvedValue(rankings);
    renderWithLens(<DashboardPage />);
    const content = await screen.findByTestId("dashboard-content");
    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(2));
    expect(content).toHaveAttribute("data-below-fold", "false");
    await act(async () => full.resolve(dashboard));
    expect(screen.getByTestId("dashboard-content")).toHaveAttribute("data-below-fold", "true");
  });

  it("opens when the full pass fails (the first pass stays painted)", async () => {
    mockLeagueType(2);
    vi.mocked(api.getDashboard).mockResolvedValueOnce(firstPass).mockRejectedValueOnce(new Error("boom"));
    vi.mocked(api.getTeamRankings).mockResolvedValue(rankings);
    renderWithLens(<DashboardPage />);
    await waitFor(() => expect(screen.getByTestId("dashboard-content")).toHaveAttribute("data-below-fold", "true"));
  });

  it("opens after the 8 s safety timeout when the full pass stalls", async () => {
    mockLeagueType(2);
    vi.mocked(api.getDashboard).mockResolvedValueOnce(firstPass).mockReturnValueOnce(deferred<DashboardResponse>().promise);
    vi.mocked(api.getTeamRankings).mockResolvedValue(rankings);
    renderWithLens(<DashboardPage />);
    await screen.findByTestId("dashboard-content");
    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("dashboard-content")).toHaveAttribute("data-below-fold", "false");
    await waitFor(() => expect(screen.getByTestId("dashboard-content")).toHaveAttribute("data-below-fold", "true"), { timeout: 9_500 });
  }, 12_000);
});

describe("DashboardPage last-known Today (stale-while-revalidate across page loads)", () => {
  const stored = { ...dashboard, marker: "stored" } as unknown as DashboardResponse;
  const live = { ...dashboard, marker: "live" } as unknown as DashboardResponse;

  it("paints this device's last-known Today before the server answers, marks it updating, then swaps in the live one", async () => {
    mockLeagueType(2);
    writeTodaySnapshot("user-1", "league-1", "Dynasty", { dashboard: stored });
    const dash = deferred<DashboardResponse>();
    vi.mocked(api.getDashboard).mockReturnValue(dash.promise);
    vi.mocked(api.getTeamRankings).mockReturnValue(deferred<LeagueTeamRankingsResponse>().promise);

    renderWithLens(<DashboardPage />);

    const content = await screen.findByTestId("dashboard-content");
    expect(content).toHaveAttribute("data-marker", "stored");
    expect(content).toHaveAttribute("data-last-known", "true");
    expect(screen.getByTestId("today-updating")).toHaveAttribute("data-state", "updating");

    await act(async () => dash.resolve({ ...live, trade_ideas_deferred: false } as DashboardResponse));
    expect(screen.getByTestId("dashboard-content")).toHaveAttribute("data-marker", "live");
    expect(screen.queryByTestId("today-updating")).not.toBeInTheDocument();
    // The live answer replaced what is stored for next time.
    expect((readTodaySnapshot("user-1", "league-1", "Dynasty")?.dashboard as unknown as { marker: string }).marker).toBe("live");
  });

  it("never paints another account's last-known Today", async () => {
    mockLeagueType(2);
    writeTodaySnapshot("someone-else", "league-1", "Dynasty", { dashboard: stored });
    vi.mocked(api.getDashboard).mockReturnValue(deferred<DashboardResponse>().promise);
    vi.mocked(api.getTeamRankings).mockReturnValue(deferred<LeagueTeamRankingsResponse>().promise);

    renderWithLens(<DashboardPage />);

    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("dashboard-content")).not.toBeInTheDocument();
    expect(screen.queryByTestId("today-updating")).not.toBeInTheDocument();
  });

  it("keeps the last-known view, saying so, when the server cannot be reached; retry asks again", async () => {
    mockLeagueType(2);
    writeTodaySnapshot("user-1", "league-1", "Dynasty", { dashboard: stored });
    vi.mocked(api.getDashboard).mockRejectedValueOnce(new ApiError(0, "offline"));
    vi.mocked(api.getTeamRankings).mockReturnValue(deferred<LeagueTeamRankingsResponse>().promise);

    renderWithLens(<DashboardPage />);

    const pill = await screen.findByText(/Could not refresh/);
    expect(pill).toHaveAttribute("data-state", "failed");
    expect(screen.getByTestId("dashboard-content")).toHaveAttribute("data-marker", "stored");
    vi.mocked(api.getDashboard).mockReturnValue(deferred<DashboardResponse>().promise);
    await act(async () => pill.click());
    await waitFor(() => expect(api.getDashboard).toHaveBeenCalledTimes(2));
  });

  it("drops the stored copy and shows the error when the server says the league is gone", async () => {
    mockLeagueType(2);
    writeTodaySnapshot("user-1", "league-1", "Dynasty", { dashboard: stored });
    vi.mocked(api.getDashboard).mockRejectedValueOnce(new ApiError(404, "League not found"));
    vi.mocked(api.getTeamRankings).mockReturnValue(deferred<LeagueTeamRankingsResponse>().promise);

    renderWithLens(<DashboardPage />);

    expect(await screen.findByText(LEAGUE_GONE_TITLE)).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-content")).not.toBeInTheDocument();
    expect(readTodaySnapshot("user-1", "league-1", "Dynasty")).toBeNull();
  });
});
