import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useParams: () => ({ leagueId: "L1" }), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { access_token: "t" }, loading: false }) }));
vi.mock("@/context/ValuationLensContext", () => ({ useValuationLens: () => ({ lens: "Dynasty", lensReady: true }) }));
vi.mock("@/components/PlayersContent", () => ({
  PlayersContent: ({ picks, refreshNotice }: { picks: unknown[]; refreshNotice: React.ReactNode }) => (
    <div>
      <span data-testid="picks">{picks.length}</span>
      {refreshNotice}
    </div>
  ),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { getLeagueRankings: vi.fn(), getLeagueDraftPicks: vi.fn(), getLeagueRosters: vi.fn(), getLeagueIdpValues: vi.fn() } };
});

import { api } from "@/lib/api";
import PlayersPage from "./page";

describe("Players page optional reads", () => {
  beforeEach(() => {
    vi.mocked(api.getLeagueRankings).mockReset().mockResolvedValue({ ok: true, players: [] } as never);
    vi.mocked(api.getLeagueDraftPicks).mockReset().mockResolvedValue({ ok: true, picks: [{}, {}], reason: "" } as never);
    vi.mocked(api.getLeagueRosters).mockReset().mockResolvedValue({ ok: true, rosters: [] } as never);
    vi.mocked(api.getLeagueIdpValues).mockReset().mockResolvedValue(null as never);
  });

  it("opens the page, says the picks did not load, and Retry brings them back (a late answer wins)", async () => {
    let finish: (value: never) => void = () => {};
    vi.mocked(api.getLeagueDraftPicks).mockRejectedValueOnce(new Error("Failed to fetch")).mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    render(<PlayersPage />);
    expect(await screen.findByTestId("optional-reads-failed-strip")).toHaveTextContent("Draft picks did not load.");
    expect(screen.getByTestId("picks")).toHaveTextContent("0");
    fireEvent.click(screen.getByTestId("optional-reads-failed-strip-retry"));
    await act(async () => {
      finish({ ok: true, picks: [{}, {}, {}], reason: "" } as never);
    });
    await waitFor(() => expect(screen.getByTestId("picks")).toHaveTextContent("3"));
    expect(screen.queryByTestId("optional-reads-failed-strip")).toBeNull();
  });

  it("shows no strip when every read succeeds", async () => {
    render(<PlayersPage />);
    expect(await screen.findByTestId("picks")).toHaveTextContent("2");
    expect(screen.queryByTestId("optional-reads-failed-strip")).toBeNull();
  });
});
