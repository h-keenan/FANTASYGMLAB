import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { LandingAuthIsland } from "@/components/LandingAuthIsland";
import { useAuth } from "@/context/AuthContext";
import { rememberReturnPath } from "@/lib/landingEntry";

const replace = vi.fn();
let reads: Array<{ data: unknown; error: unknown }> = [];

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn(), trackClientError: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { from: () => ({ select: () => Promise.resolve(reads.shift() ?? { data: [], error: null }) }) },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/api", () => ({ api: { getDevicePreferences: () => Promise.resolve({ last_league: null }) } }));
const landingRenders = vi.fn();
vi.mock("@/components/OnboardingCards", () => ({ OnboardingCards: () => { landingRenders(); return <div>OnboardingCards</div>; } }));
vi.mock("@/components/ConnectModeTabs", () => ({ ConnectModeTabs: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/SleeperImportForm", () => ({ SleeperImportForm: () => { landingRenders(); return <div>SleeperImportForm</div>; } }));
vi.mock("@/components/SignInForm", () => ({ SignInForm: () => <div>SignInForm</div> }));

describe("LandingAuthIsland saved-leagues read", () => {
  beforeEach(() => {
    localStorage.clear();
    replace.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "u1" } }, loading: false } as unknown as ReturnType<typeof useAuth>);
  });

  it("a failed read shows Try again and never the new-user connect flow; Retry reads again", async () => {
    reads = [
      { data: null, error: { message: "network down" } },
      { data: [{ league_id: "L1", league_name: "Home" }], error: null },
    ];
    render(<LandingAuthIsland />);
    const retry = await screen.findByRole("button", { name: /try again/i });
    expect(screen.queryByText("SleeperImportForm")).toBeNull();
    expect(screen.queryByText("OnboardingCards")).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(replace).toHaveBeenCalled());
  });

  it("Retry never renders the signed-out landing content for a signed-in person, not even for one frame", async () => {
    reads = [
      { data: null, error: { message: "network down" } },
      { data: [{ league_id: "L1", league_name: "Home" }], error: null },
    ];
    render(<LandingAuthIsland />);
    const retry = await screen.findByRole("button", { name: /try again/i });
    landingRenders.mockClear();
    fireEvent.click(retry);
    expect(landingRenders).not.toHaveBeenCalled();
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(landingRenders).not.toHaveBeenCalled();
  });

  it("a new account that came from an invite goes to the invite, not the connect flow", async () => {
    rememberReturnPath("/sim-lobby/ABC123");
    reads = [{ data: [], error: null }];
    render(<LandingAuthIsland />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sim-lobby/ABC123"));
    expect(screen.queryByText("SleeperImportForm")).toBeNull();
  });

  it("a new account that came from a page that needs a league sets up its league first", async () => {
    rememberReturnPath("/matchup/abc");
    reads = [{ data: [], error: null }];
    render(<LandingAuthIsland />);
    await screen.findByText("OnboardingCards");
    expect(replace).not.toHaveBeenCalled();
  });

  it("a friend's league link is dropped for someone who is not in that league, and used for someone who is", async () => {
    rememberReturnPath("/matchup/friends-league");
    reads = [{ data: [{ league_id: "L1", league_name: "Home" }], error: null }];
    const view = render(<LandingAuthIsland />);
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(replace).not.toHaveBeenCalledWith("/matchup/friends-league");
    // Dropped: opening the landing again does not send them there either.
    expect(localStorage.getItem("fd_protected_route_return_path")).toBeNull();
    view.unmount();
    replace.mockClear();
    rememberReturnPath("/matchup/L1");
    reads = [{ data: [{ league_id: "L1", league_name: "Home" }], error: null }];
    render(<LandingAuthIsland />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/matchup/L1"));
  });
});
