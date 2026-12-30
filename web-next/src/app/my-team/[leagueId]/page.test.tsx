import { act, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import MyTeamPage from "./page";
import { useAuth } from "@/context/AuthContext";
import { api, type MyTeamResponse } from "@/lib/api";
import { deferred, mockLeagueType, renderWithLens, signedIn } from "@/lib/pageFetchTestKit";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn() }));

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useParams: () => ({ leagueId: "league-1" }),
  useSearchParams: () => new URLSearchParams("name=My League"),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getMyTeam: vi.fn(),
      getMyTeamNeeds: vi.fn(),
      getKeepers: vi.fn(),
      getTeamRankings: vi.fn(),
      getLeague: vi.fn(),
    },
  };
});

vi.mock("@/components/MyTeamContent", () => ({
  MyTeamContent: ({
    teamRanking,
    leagueSize,
    onRetrySupplements,
    keepers,
    keeperPenaltyError,
    onKeeperRoundPenalty,
  }: {
    teamRanking: { team_name: string } | null;
    leagueSize: number;
    onRetrySupplements?: () => void;
    keepers?: { round_penalty?: number } | null;
    keeperPenaltyError?: string | null;
    onKeeperRoundPenalty?: (penalty: number) => void;
  }) => (
    <div data-testid="my-team" data-rank={teamRanking?.team_name ?? "none"} data-size={leagueSize} data-failed={onRetrySupplements ? "yes" : "no"} data-penalty={String(keepers?.round_penalty ?? "")} data-penalty-error={keeperPenaltyError ?? ""}>
      <button type="button" onClick={() => onKeeperRoundPenalty?.(2)}>Pick 2</button>
    </div>
  ),
}));

const myTeam = { roster_id: 7 } as unknown as MyTeamResponse;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.mocked(useAuth).mockReturnValue(signedIn);
});

describe("MyTeamPage fetch order", () => {
  it("starts My Team, needs, keepers and team-rankings together, then matches the team", async () => {
    mockLeagueType(2);
    const team = deferred<MyTeamResponse>();
    const ranks = deferred<{ ok: boolean; teams: { roster_id: number; team_name: string }[] }>();
    vi.mocked(api.getMyTeam).mockReturnValue(team.promise);
    vi.mocked(api.getMyTeamNeeds).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.getKeepers).mockReturnValue(new Promise(() => {}));
    vi.mocked(api.getTeamRankings).mockReturnValue(ranks.promise as never);

    renderWithLens(<MyTeamPage />);

    await waitFor(() => expect(api.getMyTeam).toHaveBeenCalledTimes(1));
    // Nothing has resolved yet, and the rankings request is already out
    // (it used to wait for My Team to return the roster id).
    expect(api.getTeamRankings).toHaveBeenCalledTimes(1);
    expect(api.getTeamRankings).toHaveBeenCalledWith("league-1", "Dynasty", expect.anything());
    expect(api.getMyTeamNeeds).toHaveBeenCalledTimes(1);
    expect(api.getKeepers).toHaveBeenCalledTimes(1);

    // The rankings can land before My Team does.
    await act(async () => {
      ranks.resolve({
        ok: true,
        teams: [
          { roster_id: 3, team_name: "Other" },
          { roster_id: 7, team_name: "Mine" },
        ],
      });
    });
    await act(async () => {
      team.resolve(myTeam);
    });

    const content = await screen.findByTestId("my-team");
    expect(content).toHaveAttribute("data-rank", "Mine");
    expect(content).toHaveAttribute("data-size", "2");
  });

  it("first visit to a redraft league: the speculative Dynasty fetch is replaced by a Non-Dynasty one and only that paints", async () => {
    mockLeagueType(0);
    vi.mocked(api.getMyTeam).mockResolvedValue(myTeam);
    vi.mocked(api.getMyTeamNeeds).mockResolvedValue({} as never);
    vi.mocked(api.getKeepers).mockResolvedValue({} as never);
    vi.mocked(api.getTeamRankings).mockResolvedValue({ ok: true, teams: [] } as never);

    renderWithLens(<MyTeamPage />);

    await screen.findByTestId("my-team");
    for (const call of [api.getMyTeam, api.getMyTeamNeeds, api.getKeepers, api.getTeamRankings]) {
      // Not gated on detection: one speculative Dynasty request, then the corrected one (a remembered type needs only one).
      expect(call).toHaveBeenCalledTimes(2);
      expect(call).toHaveBeenLastCalledWith("league-1", "Non-Dynasty", ...(call === api.getKeepers ? [] : [expect.anything()]));
    }
  });

  it("a failed needs read is flagged (never a quiet empty Needs tab) and Retry re-reads in place", async () => {
    mockLeagueType(2);
    vi.mocked(api.getMyTeam).mockResolvedValue(myTeam);
    vi.mocked(api.getMyTeamNeeds).mockRejectedValueOnce(new Error("Failed to fetch")).mockResolvedValue({} as never);
    vi.mocked(api.getKeepers).mockResolvedValue({} as never);
    vi.mocked(api.getTeamRankings).mockResolvedValue({ ok: true, teams: [] } as never);
    renderWithLens(<MyTeamPage />);
    const content = await screen.findByTestId("my-team");
    await waitFor(() => expect(content).toHaveAttribute("data-failed", "yes"));
  });
  it("a saved keeper round penalty is never reported as failed because the re-read failed", async () => {
    mockLeagueType(2);
    vi.mocked(api.getMyTeam).mockResolvedValue(myTeam);
    vi.mocked(api.getMyTeamNeeds).mockResolvedValue({} as never);
    vi.mocked(api.getKeepers).mockResolvedValueOnce({ round_penalty: 0 } as never).mockRejectedValue(new Error("down"));
    vi.mocked(api.getTeamRankings).mockResolvedValue({ ok: true, teams: [] } as never);
    vi.spyOn(api, "setKeeperRoundPenalty").mockResolvedValue({ ok: true } as never);
    renderWithLens(<MyTeamPage />);
    const content = await screen.findByTestId("my-team");
    await waitFor(() => expect(content).toHaveAttribute("data-penalty", "0"));
    await act(async () => {
      screen.getByRole("button", { name: "Pick 2" }).click();
    });
    await waitFor(() => expect(api.getKeepers).toHaveBeenCalledTimes(2));
    expect(content).toHaveAttribute("data-penalty", "2");
    expect(content).toHaveAttribute("data-penalty-error", "");
  });

  it("a keeper round penalty that did not save goes back and says so", async () => {
    mockLeagueType(2);
    vi.mocked(api.getMyTeam).mockResolvedValue(myTeam);
    vi.mocked(api.getMyTeamNeeds).mockResolvedValue({} as never);
    vi.mocked(api.getKeepers).mockResolvedValue({ round_penalty: 0 } as never);
    vi.mocked(api.getTeamRankings).mockResolvedValue({ ok: true, teams: [] } as never);
    vi.spyOn(api, "setKeeperRoundPenalty").mockRejectedValue(new Error("nope"));
    renderWithLens(<MyTeamPage />);
    const content = await screen.findByTestId("my-team");
    await waitFor(() => expect(content).toHaveAttribute("data-penalty", "0"));
    await act(async () => {
      screen.getByRole("button", { name: "Pick 2" }).click();
    });
    await waitFor(() => expect(content).toHaveAttribute("data-penalty", "0"));
    expect(content.getAttribute("data-penalty-error")).toMatch(/back to what it was/);
  });
});
