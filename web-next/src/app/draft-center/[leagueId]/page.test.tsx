import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import DraftCenterPage from "./page";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { mockLeagueType, renderWithLens, signedIn } from "@/lib/pageFetchTestKit";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn() }));

const router = { replace: vi.fn(), push: vi.fn() };
let query = "name=My League";
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useParams: () => ({ leagueId: "league-1" }),
  useSearchParams: () => new URLSearchParams(query),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getLeagueDraftCenter: vi.fn(), getLeagueDraftPicks: vi.fn(), getMyTeamNeeds: vi.fn(), getMyRoster: vi.fn(), getLiveDraftDiscovery: vi.fn(), getLeague: vi.fn() } };
});

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  vi.mocked(useAuth).mockReturnValue(signedIn);
  mockLeagueType(2);
});

describe("Draft page old links", () => {
  it.each(["scouting", "prospects"])("?tab=%s, the retired Draft Prospects tab, lands on Players > Prospects and reads nothing here", async (tab) => {
    query = `name=My League&tab=${tab}`;
    renderWithLens(<DraftCenterPage />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/players/league-1?name=My%20League&tab=prospects"));
    expect(api.getLeagueDraftCenter).not.toHaveBeenCalled();
  });
});
