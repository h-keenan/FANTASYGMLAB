import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import LandingPage from "./page";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { trackFeatureUse, trackUse } from "@/lib/analytics";
import { resetOnboardingAnalytics } from "@/lib/onboardingAnalytics";
import { DEVICE_PROGRESS_ID, hasCompletedOnboardingStep } from "@/lib/onboardingProgress";
import { LANDING_PENDING_ATTR, LANDING_PENDING_SCRIPT, LANDING_ROOT_ID } from "@/lib/landingPending";
import { readProtectedReturnPath, storeProtectedReturnPath } from "@/lib/protectedRouteReturn";

vi.mock("@/context/AuthContext", () => ({
  useAuth: vi.fn(),
}));

// Real analytics (lib/analytics.ts) does its own fire-and-forget network
// call -- irrelevant to what this file is testing and would otherwise hit a
// real `fetch` during these component tests.
vi.mock("@/lib/analytics", () => ({
  trackFeatureUse: vi.fn(),
  trackUse: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: vi.fn(),
  },
}));

const mockReplace = vi.fn();
const mockPush = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush }),
  useSearchParams: () => new URLSearchParams(),
}));

// These child components each have their own real logic/dependencies
// (forms, carousels, Stripe paywall copy) that are irrelevant to this
// file's concern -- whether/when `landing_viewed` fires -- and some of
// them (e.g. SleeperImportForm) pull in @/context/AuthContext themselves,
// which would conflict with the mock above. Stubbed to a one-line marker
// each so tests can assert which branch actually rendered.
vi.mock("@/components/LoadingScreen", () => ({
  LoadingScreen: () => <div>LoadingScreen</div>,
}));
vi.mock("@/lib/landingFrontDoor", () => ({ LANDING_FRONT_DOOR: "email" })); // these tests cover the email sign-in front door; the connect default is in landingFrontDoor.test.ts
vi.mock("@/components/SignInForm", () => ({
  SignInForm: () => <div>SignInForm</div>,
}));
vi.mock("@/components/OnboardingCards", () => ({
  OnboardingCards: ({ onDone }: { onDone: () => void }) => (
    <div>
      OnboardingCards
      <button type="button" onClick={onDone}>
        finish-quiz
      </button>
    </div>
  ),
}));
vi.mock("@/components/SleeperImportForm", () => ({
  SleeperImportForm: ({ onLeagueChosen }: { onLeagueChosen: (id: string, name: string) => void }) => (
    <div>
      SleeperImportForm
      <button type="button" onClick={() => onLeagueChosen("L1", "My League")}>
        choose-league
      </button>
    </div>
  ),
}));

type MockSession = { user: { id: string } };

function mockAuth(session: MockSession | null, loading = false) {
  vi.mocked(useAuth).mockReturnValue({
    session: session as never,
    loading,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signInWithOAuth: vi.fn(),
    signInAsGuest: vi.fn(),
    signOut: vi.fn(),
    deleteAccount: vi.fn(),
    upgradeGuestWithEmail: vi.fn(),
    callbackNotice: null,
    isGuest: false,
    resetPassword: vi.fn(),
    recoveryPending: false,
    completeRecovery: vi.fn(),
  });
}

function mockSavedLeagues(resolution: { data: Array<{ league_id: string; league_name: string }> } | { reject: true }) {
  vi.mocked(supabase.from).mockReturnValue({
    select:
      "reject" in resolution
        ? vi.fn().mockRejectedValue(new Error("network down"))
        : vi.fn().mockResolvedValue(resolution),
  } as never);
}

/**
 * Audit finding, 2026-10-20 (coridian_: "can you add an analytic for the
 * welcome page?"): "/" had zero analytics of its own -- only the generic
 * path-based page_view from RouteAnalytics.tsx. `landing_viewed` is the
 * event this exact purpose already exists for in modules.launch_analytics.
 * TRACKED_EVENTS/FUNNEL_STEPS; it had simply never been called from
 * web-next (only the legacy Streamlit marketing_landing.py called it).
 *
 * The one real correctness requirement (explicit in the ask): never fire
 * for a signed-in visitor who's about to be auto-redirected straight to
 * their Dashboard/Portfolio -- that's not "viewing the welcome page".
 */
describe("LandingPage welcome-page analytics", () => {
  beforeEach(() => {
    vi.mocked(trackFeatureUse).mockClear();
    mockReplace.mockClear();
    mockPush.mockClear();
  });

  /**
   * SSR conversion: the marketing view is now static server HTML, and a
   * returning signed-in visitor is kept on the LoadingScreen (never a
   * flash of marketing copy) via the landing root's pending flag, which
   * CSS uses to swap the loader in. These pin when that flag is set.
   */
  describe("returning-user pending flag", () => {
    const root = () => document.getElementById(LANDING_ROOT_ID);

    it("keeps the loader up (pending) for a returning visitor being redirected to their Dashboard", async () => {
      mockAuth({ user: { id: "user-1" } });
      mockSavedLeagues({ data: [{ league_id: "league-1", league_name: "My League" }] });
      render(<LandingPage />);

      await waitFor(() => expect(mockReplace).toHaveBeenCalled());
      expect(root()).toHaveAttribute(LANDING_PENDING_ATTR);
    });

    it("keeps the loader up (pending) for a returning visitor being redirected to Portfolio", async () => {
      mockAuth({ user: { id: "user-1" } });
      mockSavedLeagues({
        data: [
          { league_id: "league-1", league_name: "League One" },
          { league_id: "league-2", league_name: "League Two" },
        ],
      });
      render(<LandingPage />);

      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/leagues"));
      expect(root()).toHaveAttribute(LANDING_PENDING_ATTR);
    });

    it("reveals the page once a signed-in visitor's check finds zero saved leagues", async () => {
      mockAuth({ user: { id: "user-1" } });
      mockSavedLeagues({ data: [] });
      render(<LandingPage />);

      expect(await screen.findByText("OnboardingCards")).toBeInTheDocument();
      expect(root()).not.toHaveAttribute(LANDING_PENDING_ATTR);
    });

    it("never flags a signed-out visitor as pending", async () => {
      mockAuth(null);
      render(<LandingPage />);

      expect(await screen.findByText("SignInForm")).toBeInTheDocument();
      expect(root()).not.toHaveAttribute(LANDING_PENDING_ATTR);
    });

    it("clears a pending flag the inline script set once auth resolves with no session", async () => {
      mockAuth(null, true);
      const { rerender } = render(<LandingPage />);
      // Simulates the pre-paint script having guessed "returning user" from
      // a stale/expired token: left alone while auth is still loading...
      root()!.setAttribute(LANDING_PENDING_ATTR, "");
      rerender(<LandingPage />);
      expect(root()).toHaveAttribute(LANDING_PENDING_ATTR);

      // ...then corrected once auth resolves to no session.
      mockAuth(null);
      rerender(<LandingPage />);
      expect(await screen.findByText("SignInForm")).toBeInTheDocument();
      expect(root()).not.toHaveAttribute(LANDING_PENDING_ATTR);
    });
  });

  describe("pre-paint inline script", () => {
    function runScriptOn(el: HTMLElement) {
      document.body.appendChild(el);
      new Function(LANDING_PENDING_SCRIPT)();
      return el;
    }

    beforeEach(() => {
      localStorage.clear();
      document.getElementById(LANDING_ROOT_ID)?.remove();
    });

    it("flags the root when a persisted Supabase session token exists", () => {
      localStorage.setItem("sb-abcdefgh-auth-token", "{}");
      const el = document.createElement("div");
      el.id = LANDING_ROOT_ID;
      expect(runScriptOn(el)).toHaveAttribute(LANDING_PENDING_ATTR);
      el.remove();
    });

    it("leaves the root alone for a brand-new visitor (no token)", () => {
      localStorage.setItem("unrelated", "1");
      localStorage.setItem("sb-abcdefgh-auth-token-code-verifier", "x");
      const el = document.createElement("div");
      el.id = LANDING_ROOT_ID;
      expect(runScriptOn(el)).not.toHaveAttribute(LANDING_PENDING_ATTR);
      el.remove();
    });
  });

  it("fires landing_viewed once for a brand-new (signed-out) visitor seeing the sign-in form", async () => {
    mockAuth(null);
    render(<LandingPage />);

    expect(await screen.findByText("SignInForm")).toBeInTheDocument();
    expect(trackFeatureUse).toHaveBeenCalledTimes(1);
    expect(trackFeatureUse).toHaveBeenCalledWith("landing_viewed", { props: { source_surface: "landing_hero" } });
  });

  it("does not fire landing_viewed while auth is still resolving", () => {
    mockAuth(null, true);
    render(<LandingPage />);

    // The marketing content is server-rendered and present regardless; only
    // the auth island's slot is held back until auth resolves.
    expect(screen.getByRole("heading", { name: /Fantasy football advice for your exact roster/ })).toBeInTheDocument();
    expect(screen.queryByText("SignInForm")).toBeNull();
    expect(trackFeatureUse).not.toHaveBeenCalled();
  });

  it("fires landing_viewed once a signed-in visitor with zero saved leagues reaches real onboarding content", async () => {
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [] });
    render(<LandingPage />);

    expect(await screen.findByText("OnboardingCards")).toBeInTheDocument();
    // The landing_viewed effect runs after the commit that shows the carousel,
    // so findByText can resolve one tick before it fires; wait for it (still
    // asserting exactly one call).
    await waitFor(() => expect(trackFeatureUse).toHaveBeenCalledTimes(1));
    expect(trackFeatureUse).toHaveBeenCalledWith("landing_viewed", { props: { source_surface: "landing_hero" } });
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("never fires landing_viewed for a returning visitor auto-redirected to their single saved league's Dashboard", async () => {
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [{ league_id: "league-1", league_name: "My League" }] });
    render(<LandingPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/dashboard/league-1?name=My%20League"));
    expect(trackFeatureUse).not.toHaveBeenCalled();
  });

  it("never fires landing_viewed for a returning visitor auto-redirected to Portfolio (2+ saved leagues)", async () => {
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({
      data: [
        { league_id: "league-1", league_name: "League One" },
        { league_id: "league-2", league_name: "League Two" },
      ],
    });
    render(<LandingPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/leagues"));
    expect(trackFeatureUse).not.toHaveBeenCalled();
  });

  it("fires landing_viewed once the saved-leagues check fails and falls through to real content", async () => {
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ reject: true });
    render(<LandingPage />);

    expect(await screen.findByText("OnboardingCards")).toBeInTheDocument();
    // The carousel is shown as soon as the session is known (accountReady); `landing_viewed` fires later, when the
    // saved-leagues check settles. The old assertion ran right after findByText and raced that async check: it passed
    // on a fast machine and failed in CI. Wait for the event, then assert it fired exactly once.
    await waitFor(() => expect(trackFeatureUse).toHaveBeenCalledTimes(1));
    expect(trackFeatureUse).toHaveBeenCalledWith("landing_viewed", { props: { source_surface: "landing_hero" } });
  });
});

// P0 UX audit, 2026-10-27: a signed-out visitor bounced from /premium or
// /connect-league used to always land on Dashboard/Portfolio after signing
// back in, losing whatever they actually clicked through for. Only applies
// to an EXISTING account (1+ saved leagues) -- a brand-new signup must
// still go through the onboarding carousel/paywall regardless of any
// stored return path (see protectedRouteReturn.ts's own comment on why).
describe("LandingPage existing-user protected-route return path", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("returns a single-league account to a stored /premium path instead of their Dashboard", async () => {
    storeProtectedReturnPath(window.localStorage, "/premium");
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [{ league_id: "league-1", league_name: "My League" }] });
    render(<LandingPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/premium"));
    expect(mockReplace).not.toHaveBeenCalledWith("/dashboard/league-1?name=My%20League");
    expect(readProtectedReturnPath(window.localStorage)).toBeNull();
  });

  it("returns a multi-league account to a stored /connect-league path instead of Portfolio", async () => {
    storeProtectedReturnPath(window.localStorage, "/connect-league");
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({
      data: [
        { league_id: "league-1", league_name: "League One" },
        { league_id: "league-2", league_name: "League Two" },
      ],
    });
    render(<LandingPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/connect-league"));
    expect(mockReplace).not.toHaveBeenCalledWith("/leagues");
  });

  it("ignores a stored return path for a brand-new signup with zero saved leagues", async () => {
    storeProtectedReturnPath(window.localStorage, "/premium");
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [] });
    render(<LandingPage />);

    expect(await screen.findByText("OnboardingCards")).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("falls back to the normal Dashboard redirect when nothing is stored", async () => {
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [{ league_id: "league-1", league_name: "My League" }] });
    render(<LandingPage />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/dashboard/league-1?name=My%20League"));
  });
});

describe("LandingPage simplified content", () => {
  it("leads with the one headline and the short brief", () => {
    mockAuth(null);
    render(<LandingPage />);
    expect(
      screen.getByRole("heading", { level: 1, name: /Fantasy football advice for your exact roster\./ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Connect your league from Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague/)).toBeInTheDocument();
    expect(screen.getByTestId("landing-create")).toHaveTextContent("Get started free");
    expect(screen.getByTestId("landing-create")).toHaveAttribute("href", "#get-started");
    expect(screen.queryByText(/Paste your Sleeper username/)).not.toBeInTheDocument();
  });

  it("shows three platform buttons: App Store disabled until configured, Google Play with its UTM referrer, web via connect", async () => {
    mockAuth(null);
    render(<LandingPage />);
    expect(await screen.findByText("SignInForm")).toBeInTheDocument();

    const ios = screen.getByTestId("platform-ios");
    expect(ios).toHaveAttribute("aria-disabled", "true");
    expect(ios).toHaveTextContent("iPhone & iPad");
    expect(ios).toHaveTextContent("App Store: coming soon");
    expect(ios.tagName).not.toBe("A");

    const android = screen.getByTestId("platform-android");
    expect(android).toHaveAttribute("href", "https://play.google.com/store/apps/details?id=com.fantasygmlab.app&referrer=utm_source%3Dweb_landing%26utm_medium%3Dsite_cta%26utm_campaign%3Dapp_modules");
    expect(android).toHaveTextContent("Android");
    expect(android).toHaveTextContent("Get it on Google Play");

    const web = screen.getByTestId("platform-web");
    expect(web).toHaveTextContent("Mac & Windows");
    expect(web).toHaveTextContent("Open in your browser");
    expect(web).toHaveAttribute("href", "#get-started");
    expect(document.getElementById("get-started")).not.toBeNull();
  });

  it("offers a practice season (Fantasy Sim quickstart), three new-to-fantasy steps and the sample league", () => {
    mockAuth(null);
    render(<LandingPage />);
    const steps = screen.getByTestId("landing-new-to-fantasy");
    expect(steps).toHaveTextContent("Pick a team you like");
    expect(steps).toHaveTextContent("Play a practice season");
    expect(steps).toHaveTextContent("Join a real league");
    const practice = screen.getByTestId("practice-season-link");
    expect(practice).toHaveAttribute("href", "/gm-game?quickstart=1");
    expect(screen.getByTestId("sample-league-link")).toHaveAttribute("href", "/sample-league");
  });

  it("states an honest status for each platform: only Sleeper is full", () => {
    mockAuth(null);
    render(<LandingPage />);
    const strip = screen.getByTestId("landing-platform-status");
    const items = Array.from(strip.querySelectorAll("li")).map((li) => [li.querySelector("b")?.textContent, li.getAttribute("data-full")]);
    expect(items).toEqual([
      ["Sleeper", "true"],
      ["ESPN", "false"],
      ["Yahoo", "false"],
      ["Fleaflicker", "false"],
      ["MyFantasyLeague", "false"],
    ]);
    expect(strip).toHaveTextContent("Beta");
    expect(strip).toHaveTextContent("Private leagues need your ESPN login cookies");
  });

  it("shows each real sample-league capture once (3 slides, no drawn illustrations), one sample label, and a sticky account button", () => {
    mockAuth(null);
    render(<LandingPage />);
    const alts = screen.getAllByRole("img", { name: /^Sample league/ }).map((i) => i.getAttribute("alt"));
    expect(alts).toHaveLength(3);
    expect(new Set(alts).size).toBe(alts.length);
    expect(screen.queryAllByRole("img", { name: /^Illustration of/ })).toHaveLength(0);
    expect(screen.getAllByText(/Screens from the sample league/)).toHaveLength(1);
    // Fantasy Sim has no sample league to capture, so it is plain lines, not screens.
    expect(within(screen.getByTestId("landing-sim-points")).getAllByRole("heading", { level: 3 })).toHaveLength(5);
    expect(screen.getByTestId("landing-sticky-create")).toHaveTextContent("Get started free");
  });

  it("links Privacy, Terms, Refunds, Support and Methodology in the footer", () => {
    mockAuth(null);
    render(<LandingPage />);
    const footer = screen.getByRole("contentinfo");
    const links = Array.from(footer.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")]);
    for (const pair of [
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Refunds", "/refund"],
      ["Support", "/support"],
      ["Methodology", "/methodology"],
      ["Start your first league", "/start-your-first-league"],
    ]) {
      expect(links).toContainEqual(pair);
    }
  });

  it("links the guide, trade analyzer, rankings hub and methodology from the body and footer", () => {
    mockAuth(null);
    render(<LandingPage />);
    const body = screen.getByTestId("landing-learn-links");
    const hrefs = Array.from(body.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/start-your-first-league", "/trade-analyzer", "/dynasty-tools", "/methodology"]);
    const footer = Array.from(screen.getByRole("contentinfo").querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(footer).toEqual(expect.arrayContaining(["/trade-analyzer", "/dynasty-tools"]));
  });

  it("emits Organization and WebSite JSON-LD with the canonical origin", () => {
    mockAuth(null);
    const { container } = render(<LandingPage />);
    const blocks = Array.from(container.querySelectorAll('script[type="application/ld+json"]')).map((el) => JSON.parse(el.textContent || "{}"));
    expect(blocks.map((b) => b["@type"]).sort()).toEqual(["Organization", "WebSite"]);
    for (const b of blocks) {
      expect(b.name).toBe("FantasyDesk");
      expect(b.url).toBe("https://app.fantasygmlab.com");
    }
  });

  it("no longer renders the trade card, steps, feature cards, seasonal strip, phone screens or trial headline", () => {
    mockAuth(null);
    render(<LandingPage />);
    expect(screen.queryByTestId("landing-trade-card")).toBeNull();
    expect(screen.queryByTestId("landing-seasonal")).toBeNull();
    expect(screen.queryByRole("heading", { name: "How it works" })).toBeNull();
    expect(screen.queryByText("Trade verdicts that know your roster")).toBeNull();
    expect(screen.queryByTestId("landing-free-vs-pro")).toBeNull();
    expect(screen.queryByText(/The Pro trial needs a card/)).toBeNull();
    expect(screen.queryAllByRole("img", { name: /shown with sample league data/ })).toHaveLength(0);
    expect(screen.queryByText(/Dynasty = fantasy leagues where you keep/)).toBeNull();
  });

  it("uses no em-dashes in the visible copy", () => {
    mockAuth(null);
    const { container } = render(<LandingPage />);
    expect(container.textContent).not.toMatch(/\u2014/);
  });

  it("carries the shared-analysis hero line in the HTML for share_card visits (CSS picks the variant)", () => {
    mockAuth(null);
    render(<LandingPage />);
    expect(
      screen.getByText("Someone shared a FantasyDesk trade verdict. Get yours for your own league."),
    ).toHaveClass("lp-share-only");
  });
});

describe("LandingPage onboarding progress persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("does not replay the carousel for a signed-in account that already finished it, and goes straight to connect", async () => {
    window.localStorage.setItem("fgl:onboarding:carousel:user-1", "1");
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [] });
    render(<LandingPage />);
    expect(await screen.findByText(/SleeperImportForm/)).toBeInTheDocument();
    expect(screen.queryByText("OnboardingCards")).toBeNull();
  });

  it("sends a chosen league straight to its view (no paywall wall) and arms the dismissible offer once", async () => {
    window.localStorage.setItem("fgl:onboarding:carousel:user-1", "1");
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [] });
    render(<LandingPage />);
    fireEvent.click(await screen.findByText("choose-league"));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("fgl:onboarding:offer_armed:user-1")).toBe("1");
    expect(window.localStorage.getItem("fgl:onboarding:paywall:user-1")).toBeNull();
  });

  it("does not re-arm an offer the person already dismissed", async () => {
    window.localStorage.setItem("fgl:onboarding:carousel:user-1", "1");
    window.localStorage.setItem("fgl:onboarding:paywall:user-1", "1");
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [] });
    render(<LandingPage />);
    fireEvent.click(await screen.findByText("choose-league"));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem("fgl:onboarding:offer_armed:user-1")).toBeNull();
  });

  it("goes straight to league connect once carousel and trial offer were both done", async () => {
    window.localStorage.setItem("fgl:onboarding:carousel:user-1", "1");
    window.localStorage.setItem("fgl:onboarding:paywall:user-1", "1");
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [] });
    render(<LandingPage />);
    expect(await screen.findByText("SleeperImportForm")).toBeInTheDocument();
    // The signed-in connect step leads with what the person has to do.
    expect(screen.getByTestId("connect-first-heading")).toHaveTextContent("Connect your league");
  });

  it("still shows the carousel to a different account on the same browser", async () => {
    window.localStorage.setItem("fgl:onboarding:carousel:user-1", "1");
    mockAuth({ user: { id: "user-2" } });
    mockSavedLeagues({ data: [] });
    render(<LandingPage />);
    expect(await screen.findByText("OnboardingCards")).toBeInTheDocument();
  });
});

describe("LandingPage SEO metadata", () => {
  it("has a descriptive title, a canonical, and no stale 'Paste your Sleeper username' promise", async () => {
    const { metadata } = await import("./page");
    expect(String(metadata.title)).toMatch(/dynasty trades/i);
    expect(String(metadata.title)).not.toBe("FantasyDesk");
    expect(metadata.alternates?.canonical).toBe("https://app.fantasygmlab.com/");
    expect(String(metadata.description)).not.toMatch(/Paste your Sleeper username/);
  });

});

describe("LandingPage signed-in view", () => {
  it("flags the root signed-in (CSS hides marketing) once a session resolves, and not for guests", async () => {
    mockAuth({ user: { id: "user-1" } });
    mockSavedLeagues({ data: [] });
    const { unmount } = render(<LandingPage />);
    await waitFor(() => expect(document.getElementById(LANDING_ROOT_ID)).toHaveAttribute("data-landing-signed-in"));
    expect(document.querySelectorAll(".lp-marketing").length).toBeGreaterThan(0);
    unmount();
    mockAuth(null);
    render(<LandingPage />);
    await screen.findByText("SignInForm");
    expect(document.getElementById(LANDING_ROOT_ID)).not.toHaveAttribute("data-landing-signed-in");
  });

});


// The onboarding quiz does not gate the page: it opens AFTER the visitor picks a connect entry (Mac & Windows or "Connect it").
describe("LandingPage product-first hero", () => {
  beforeEach(() => {
    localStorage.clear();
    resetOnboardingAnalytics();
    vi.mocked(trackUse).mockClear();
    mockPush.mockClear();
    mockAuth(null);
  });

  it("shows the brand mark once: no lockup image in the page body (the site header carries it)", () => {
    const { container } = render(<LandingPage />);
    expect(container.querySelector('img[alt="FantasyDesk"]')).toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("does not show the quiz before the visitor chooses a path", async () => {
    render(<LandingPage />);
    expect(await screen.findByText("SignInForm")).toBeInTheDocument();
    expect(screen.queryByText("OnboardingCards")).toBeNull();
  });

  it("the quiz appears after the connect CTA and the visitor lands on the connect form; a repeat visit skips the quiz", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<LandingPage />);
    fireEvent.click(screen.getByTestId("platform-web"));
    expect(screen.getByText("OnboardingCards")).toBeInTheDocument();
    fireEvent.click(screen.getByText("finish-quiz"));
    expect(mockPush).not.toHaveBeenCalled();
    // A second tap (quiz already done on this device) goes straight to the form, no quiz.
    fireEvent.click(screen.getByTestId("platform-web"));
    expect(screen.queryByText("OnboardingCards")).toBeNull();
    expect(scroll).toHaveBeenCalled();
  });

  it("the quiz also opens from the Get started free button, then scrolls to the form", () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(<LandingPage />);
    fireEvent.click(screen.getByTestId("landing-create"));
    expect(screen.getByText("OnboardingCards")).toBeInTheDocument();
    fireEvent.click(screen.getByText("finish-quiz"));
    expect(screen.queryByText("OnboardingCards")).toBeNull();
    expect(hasCompletedOnboardingStep(DEVICE_PROGRESS_ID, "carousel")).toBe(true);
  });

  it("a device that already did the quiz goes straight to the form from Mac & Windows", () => {
    localStorage.setItem(`fgl:onboarding:carousel:${DEVICE_PROGRESS_ID}`, "1");
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(<LandingPage />);
    fireEvent.click(screen.getByTestId("platform-web"));
    expect(screen.queryByText("OnboardingCards")).toBeNull();
    expect(scroll).toHaveBeenCalled();
  });
});

// Owner iPhone screenshots 2026-12: the page stacked a second "Connect your league" block (provider grid, sample button,
// sign-in link) under the hero. Default front door: the hero is the only starting point until the visitor asks to connect.
describe("LandingPage one-screen landing (connect front door)", () => {
  it("does not render the stacked connect block under the hero until Connect it / Mac & Windows is chosen", async () => {
    vi.resetModules();
    vi.doMock("@/lib/landingFrontDoor", () => ({ LANDING_FRONT_DOOR: "connect" }));
    const { default: Page } = await import("./page");
    mockAuth(null);
    localStorage.setItem(`fgl:onboarding:carousel:${DEVICE_PROGRESS_ID}`, "1");
    render(<Page />);
    expect(screen.queryByText("Connect your league", { selector: "h2" })).toBeNull();
    expect(screen.queryByText("Sign in or create an account")).toBeNull();
    // Exactly one sample-league entry in the hero.
    expect(screen.getAllByTestId("sample-league-link")).toHaveLength(1);
    expect(screen.getByTestId("landing-create")).toBeInTheDocument();
    Element.prototype.scrollIntoView = vi.fn();
    fireEvent.click(screen.getByTestId("platform-web"));
    expect(await screen.findByTestId("connect-hero")).toBeInTheDocument();
    vi.doMock("@/lib/landingFrontDoor", () => ({ LANDING_FRONT_DOOR: "email" }));
  });
});
