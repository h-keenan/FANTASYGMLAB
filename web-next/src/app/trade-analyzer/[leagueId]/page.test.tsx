import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useParams: () => ({ leagueId: "L1" }), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { access_token: "t" }, loading: false }) }));
vi.mock("@/context/ValuationLensContext", () => ({ useValuationLens: () => ({ lens: "Dynasty", lensReady: true }) }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn() }));
vi.mock("@/lib/leaguePlayerSearch", () => ({ fetchMissingPlayersById: () => Promise.resolve([]), mergeSearchMatches: (p: unknown[]) => p }));
vi.mock("@/components/TradeAnalyzerContent", () => ({
  TradeAnalyzerContent: ({ picks, picksUnread, refreshNotice }: { picks: unknown[]; picksUnread: boolean; refreshNotice: React.ReactNode }) => (
    <div>
      <span data-testid="picks" data-unread={String(picksUnread)}>{picks.length}</span>
      {refreshNotice}
    </div>
  ),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: { getMyRoster: vi.fn(), getLeagueRankings: vi.fn(), getLeagueDraftPicks: vi.fn(), getLeagueRosters: vi.fn(), getLeagueTeamProfiles: vi.fn(), getLeagueIdpValues: vi.fn() },
  };
});

import { api } from "@/lib/api";
import TradeAnalyzerPage from "./page";

describe("Trade Analyzer page optional reads", () => {
  beforeEach(() => {
    vi.mocked(api.getMyRoster).mockReset().mockResolvedValue({ ok: true, roster: null } as never);
    vi.mocked(api.getLeagueRankings).mockReset().mockResolvedValue({ ok: true, players: [] } as never);
    vi.mocked(api.getLeagueDraftPicks).mockReset().mockResolvedValue({ ok: true, picks: [], reason: "" } as never);
    vi.mocked(api.getLeagueRosters).mockReset().mockResolvedValue({ ok: true, rosters: [] } as never);
    vi.mocked(api.getLeagueTeamProfiles).mockReset().mockResolvedValue({ ok: true, profiles: {} } as never);
    vi.mocked(api.getLeagueIdpValues).mockReset().mockResolvedValue(null as never);
  });

  it("keeps the page, says rosters and picks did not load, marks picks unread, and a late retry clears it", async () => {
    let finish: (value: never) => void = () => {};
    vi.mocked(api.getLeagueDraftPicks).mockRejectedValueOnce(new Error("down")).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    vi.mocked(api.getLeagueRosters).mockRejectedValueOnce(new Error("down"));
    render(<TradeAnalyzerPage />);
    expect(await screen.findByTestId("optional-reads-failed-strip")).toHaveTextContent("Draft picks and rosters did not load.");
    expect(screen.getByTestId("picks")).toHaveAttribute("data-unread", "true");
    fireEvent.click(screen.getByTestId("optional-reads-failed-strip-retry"));
    await act(async () => {
      finish({ ok: true, picks: [{}], reason: "" } as never);
    });
    await waitFor(() => expect(screen.getByTestId("picks")).toHaveAttribute("data-unread", "false"));
    expect(screen.getByTestId("picks")).toHaveTextContent("1");
    expect(screen.queryByTestId("optional-reads-failed-strip")).toBeNull();
  });

  it("a valid not-supported answer is an answer: picks are not unread and no strip shows", async () => {
    vi.mocked(api.getLeagueDraftPicks).mockResolvedValue({ ok: true, picks: [], reason: "espn_not_supported" } as never);
    render(<TradeAnalyzerPage />);
    const picks = await screen.findByTestId("picks");
    expect(picks).toHaveAttribute("data-unread", "false");
    expect(screen.queryByTestId("optional-reads-failed-strip")).toBeNull();
  });
});
