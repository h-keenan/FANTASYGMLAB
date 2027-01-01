import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppHeader } from "./AppHeader";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { LANDING_SIGNIN_EVENT } from "@/lib/landingSample";

/**
 * Covers two real, confirmed bugs from a coridian_ screenshot: the header
 * showing a raw Sleeper league_id instead of a league name, and the
 * "Dynasty ▾" lens dropdown clipping off the right edge of the screen.
 */

const mockSearchParams = { get: vi.fn() };
const mockParams: { leagueId?: string } = { leagueId: "league-7" };

const nav = vi.hoisted(() => ({ pathname: "/dashboard/league-7" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useParams: () => mockParams,
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("@/context/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: { from: vi.fn() },
}));

// Real VALUATION_LENS_OPTIONS (for EvaluationLensButton's own options list),
// but a fixed, un-mocked-provider-needing `useValuationLens` — these tests
// aren't about the lens value itself, just the header's league-name
// resolution and the lens dropdown's anchoring.
vi.mock("@/context/ValuationLensContext", async () => {
  const actual =
    await vi.importActual<typeof import("@/context/ValuationLensContext")>("@/context/ValuationLensContext");
  return {
    ...actual,
    useValuationLens: () => ({ lens: "Dynasty", setLens: vi.fn() }),
  };
});

function mockSavedLeagues(rows: { league_id: string; league_name: string | null }[]) {
  vi.mocked(supabase.from).mockReturnValue({
    select: vi.fn().mockResolvedValue({ data: rows }),
  } as never);
}

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({
    session: null,
    loading: false,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signInWithOAuth: vi.fn(),
    signInAsGuest: vi.fn(),
    signOut: vi.fn(),
    deleteAccount: vi.fn(),
    upgradeGuestWithEmail: vi.fn(),
    callbackNotice: null,
    isGuest: false,
  } as never);
  mockParams.leagueId = "league-7";
  mockSearchParams.get.mockReset();
  mockSavedLeagues([]);
});

// Bug 1: HeaderLeagueControls used to compute `leagueName` purely from the
// `?name=` query param with no fallback, so any link into a `[leagueId]`
// route that forgot it (PortfolioContent.tsx's "Watch live draft →",
// GuessThePlayerCard.tsx's and GuessThePlayerNameMatchCard.tsx's "League
// Leaderboard →") left the header showing the raw numeric league_id.
describe("AppHeader league name", () => {
  it("shows the real league name from the `?name=` query param (how all 3 previously-broken links now arrive)", async () => {
    mockSearchParams.get.mockImplementation((key: string) => (key === "name" ? "Dynasty Overlords" : null));
    render(<AppHeader />);

    expect(await screen.findByRole("button", { name: /Dynasty Overlords/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^league-7/ })).not.toBeInTheDocument();
  });

  // The structural fix: even without `?name=` at all, the header resolves
  // the real name from the same `saved_leagues` data the switcher's own
  // dropdown already fetches, instead of silently displaying the raw id.
  // This is what makes the whole bug class unable to recur even if a
  // future call site forgets the query param.
  it("resolves the real league name from saved_leagues when `?name=` is absent", async () => {
    mockSearchParams.get.mockReturnValue(null);
    mockSavedLeagues([{ league_id: "league-7", league_name: "Dynasty Overlords" }]);
    render(<AppHeader />);

    expect(await screen.findByRole("button", { name: /Dynasty Overlords/ })).toBeInTheDocument();
  });

  it("falls back to a friendly name (never the raw id) when no name is available anywhere (saved_leagues empty, no query param)", async () => {
    mockSearchParams.get.mockReturnValue(null);
    mockSavedLeagues([]);
    render(<AppHeader />);

    expect(await screen.findByRole("button", { name: /Your league/ })).toBeInTheDocument();
  });
});

describe("AppHeader (wide / signed-out bar)", () => {
  it("an immersive page (live draft) gets the minimal bar: no league identity, search or bell", async () => {
    nav.pathname = "/live-draft/league-7";
    render(<AppHeader />);
    expect(screen.queryByTestId("league-identity")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Search players/ })).not.toBeInTheDocument();
    nav.pathname = "/dashboard/league-7";
  });
});

describe("AppHeader signed-out landing Log in", () => {
  it("shows a labeled Log in button on the signed-out landing that opens the log in pop-up", async () => {
    nav.pathname = "/";
    const heard = vi.fn();
    window.addEventListener(LANDING_SIGNIN_EVENT, heard);
    render(<AppHeader />);
    const button = await screen.findByRole("button", { name: "Log in" });
    expect(button).toHaveTextContent("Log in");
    fireEvent.click(button);
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(LANDING_SIGNIN_EVENT, heard);
  });

  it("shows it on every public page too, as a link that goes to the sign-in step", () => {
    for (const path of ["/news", "/methodology", "/sample-league", "/premium"]) {
      nav.pathname = path;
      const { unmount } = render(<AppHeader />);
      expect(screen.getByRole("link", { name: "Log in" })).toHaveAttribute("href", "/#sign-in");
      unmount();
    }
  });

  it("adds a primary Start free on public pages that are not the connect flow, and not anywhere else", () => {
    for (const path of ["/news", "/dynasty-tools", "/dynasty-players/some-player", "/trade-analyzer"]) {
      nav.pathname = path;
      const { unmount } = render(<AppHeader />);
      const start = screen.getByRole("link", { name: "Start free" });
      expect(start.getAttribute("href")).toMatch(/^\/\?.*utm_medium=site_cta.*#get-started$/);
      unmount();
    }
    for (const path of ["/", "/onboarding", "/premium", "/connect-league", "/sample-league", "/pricing"]) {
      nav.pathname = path;
      const { unmount } = render(<AppHeader />);
      expect(screen.queryByRole("link", { name: "Start free" })).toBeNull();
      unmount();
    }
  });

  it("names the page in the header on every public text page, not only some", () => {
    const expected: Record<string, string> = { "/contact": "Contact", "/support": "Support", "/methodology": "Methodology", "/terms": "Terms", "/privacy": "Privacy", "/refund": "Refunds" };
    for (const [path, name] of Object.entries(expected)) {
      nav.pathname = path;
      const { unmount } = render(<AppHeader />);
      expect(screen.getByTestId("header-public-title")).toHaveTextContent(name);
      unmount();
    }
  });

  it("the account menu opens with focus inside, moves with arrow keys, closes on Escape and gives focus back", () => {
    nav.pathname = "/methodology";
    render(<AppHeader />);
    const trigger = screen.getByRole("button", { name: "Account" });
    fireEvent.click(trigger);
    const items = screen.getAllByRole("menuitem");
    expect(items[0]).toHaveTextContent("How We Evaluate");
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: "ArrowDown" });
    expect(document.activeElement).toBe(items[1]);
    fireEvent.keyDown(items[1], { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("does not show it when signed in", () => {
    nav.pathname = "/";
    vi.mocked(useAuth).mockReturnValue({ ...vi.mocked(useAuth)(), session: { user: { id: "u" } } } as never);
    render(<AppHeader />);
    expect(screen.queryByRole("button", { name: "Log in" })).toBeNull();
    nav.pathname = "/news";
    render(<AppHeader />);
    expect(screen.queryByRole("link", { name: "Start free" })).toBeNull();
  });
});

describe("signing out from the header", () => {
  const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "Account" }));

  it("a guest gets the full question before anything is lost", async () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "g" } }, loading: false, isGuest: true, signOut } as never);
    render(<AppHeader />);
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(signOut).not.toHaveBeenCalled();
    expect(await screen.findByText("Sign out of guest mode?")).toBeInTheDocument();
  });

  it("an account keeps the two-tap sign out", () => {
    const signOut = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "a" } }, loading: false, isGuest: false, signOut } as never);
    render(<AppHeader />);
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    expect(signOut).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "Tap again to confirm" }));
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
