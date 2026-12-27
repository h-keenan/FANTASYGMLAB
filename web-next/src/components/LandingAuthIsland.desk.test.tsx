import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LandingAuthIsland } from "@/components/LandingAuthIsland";
import { useAuth } from "@/context/AuthContext";
import { writeLastLeague } from "@/lib/lastLeagueHint";

const h = vi.hoisted(() => ({ replace: vi.fn(), leagues: [] as Array<{ league_id: string; league_name: string }> }));
vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { from: () => ({ select: () => Promise.resolve({ data: h.leagues, error: null }) }) },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/OnboardingCards", () => ({ OnboardingCards: () => <div>OnboardingCards</div> }));
vi.mock("@/components/ConnectModeTabs", () => ({ ConnectModeTabs: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/SleeperImportForm", () => ({ SleeperImportForm: () => <div>SleeperImportForm</div> }));
vi.mock("@/components/SignInForm", () => ({ SignInForm: () => <div>SignInForm</div> }));

describe("LandingAuthIsland sends a signed-in person to The Desk", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    h.replace.mockClear();
    h.leagues = [];
    vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "u1" } }, loading: false } as unknown as ReturnType<typeof useAuth>);
  });

  it("with a league this device remembers", async () => {
    writeLastLeague("u1", "123", "Sunday Regulars");
    render(<LandingAuthIsland />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/desk"));
  });

  it("with one saved league and nothing remembered", async () => {
    h.leagues = [{ league_id: "123", league_name: "Sunday Regulars" }];
    render(<LandingAuthIsland />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/desk"));
  });

  it("with several saved leagues", async () => {
    h.leagues = [
      { league_id: "123", league_name: "Sunday Regulars" },
      { league_id: "456", league_name: "Work League" },
    ];
    render(<LandingAuthIsland />);
    await waitFor(() => expect(h.replace).toHaveBeenCalledWith("/desk"));
    expect(h.replace).not.toHaveBeenCalledWith(expect.stringContaining("/dashboard"));
    expect(h.replace).not.toHaveBeenCalledWith("/leagues");
  });
});
