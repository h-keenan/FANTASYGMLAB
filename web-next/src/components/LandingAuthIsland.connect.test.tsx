import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LandingAuthIsland } from "@/components/LandingAuthIsland";
import { useAuth } from "@/context/AuthContext";
import { trackUse } from "@/lib/analytics";
import { LANDING_CONNECT_EVENT, LANDING_SIGNIN_EVENT } from "@/lib/landingSample";
import { resetOnboardingAnalytics } from "@/lib/onboardingAnalytics";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/OnboardingCards", () => ({ OnboardingCards: () => <div>OnboardingCards</div> }));
vi.mock("@/components/ConnectModeTabs", () => ({ ConnectModeTabs: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/SleeperImportForm", () => ({ SleeperImportForm: () => <div>SleeperImportForm</div> }));
vi.mock("@/components/SignInForm", () => ({ SignInForm: () => <div>SignInForm</div> }));

const STEP_VIEWED_CONNECT = ["onboarding", "step_viewed", { props: { step: "connect", step_index: 2 } }];
const connectViews = () => vi.mocked(trackUse).mock.calls.filter((c) => JSON.stringify(c) === JSON.stringify(STEP_VIEWED_CONNECT));

// The default front door is "connect". The quiz no longer gates it: a signed-out first visit lands on the connect form, and
// the funnel's connect step_viewed fires when that form is actually seen (scrolled into view, or the visitor chose Connect).
describe("LandingAuthIsland signed-out connect door", () => {
  beforeEach(() => {
    localStorage.clear();
    resetOnboardingAnalytics();
    vi.mocked(trackUse).mockClear();
    vi.mocked(useAuth).mockReturnValue({ session: null, loading: false } as unknown as ReturnType<typeof useAuth>);
    vi.stubGlobal("IntersectionObserver", undefined);
  });

  // One screen: the connect flow (and its sample-league button, tabs and sign-in link) is not stacked under the hero.
  it("keeps the connect flow collapsed until asked, so the hero is the only starting point", () => {
    render(<LandingAuthIsland />);
    expect(screen.queryByTestId("connect-hero")).toBeNull();
    expect(screen.queryByText("SleeperImportForm")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Connect your league" })).toBeNull();
  });

  it("the header's Log in opens a pop-up over the page, without opening the connect section, and closes again", async () => {
    render(<LandingAuthIsland />);
    act(() => { window.dispatchEvent(new Event(LANDING_SIGNIN_EVENT)); });
    const popup = screen.getByRole("dialog", { name: "Log in" });
    await waitFor(() => expect(popup).toHaveTextContent("SignInForm"));
    expect(screen.queryByTestId("connect-hero")).toBeNull();
    fireEvent.keyDown(popup, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Log in" })).toBeNull();
  });

  it("opens on a #get-started deep link", () => {
    window.location.hash = "#get-started";
    render(<LandingAuthIsland />);
    window.location.hash = "";
    expect(screen.getByTestId("connect-hero")).toBeInTheDocument();
  });

  it("a #sign-in link opens the pop-up; closing it drops the hash, and a second link opens it again", () => {
    window.location.hash = "#sign-in";
    render(<LandingAuthIsland />);
    expect(screen.queryByTestId("connect-hero")).toBeNull();
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Log in" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Log in" })).toBeNull();
    expect(window.location.hash).toBe("");
    act(() => { window.location.hash = "#sign-in"; window.dispatchEvent(new Event("hashchange")); });
    expect(screen.getByRole("dialog", { name: "Log in" })).toBeInTheDocument();
    window.location.hash = "";
  });

  it("coming back from a log in that did not finish opens the pop-up by itself, until it is closed", () => {
    vi.mocked(useAuth).mockReturnValue({ session: null, loading: false, callbackNotice: { fallback: "link-failed", message: "Cancelled" } } as unknown as ReturnType<typeof useAuth>);
    render(<LandingAuthIsland />);
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Log in" }), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Log in" })).toBeNull();
  });

  it("shows the connect form (not the quiz) once asked, under an h2 so the page keeps one h1", () => {
    render(<LandingAuthIsland />);
    act(() => { window.dispatchEvent(new Event(LANDING_CONNECT_EVENT)); });
    expect(screen.getByTestId("connect-hero")).toBeInTheDocument();
    expect(screen.queryByText("OnboardingCards")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Connect your league" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("counts the connect step viewed once the visitor chose Connect (the CTA event), and only once", () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    render(<LandingAuthIsland />);
    expect(connectViews()).toHaveLength(0);
    act(() => { window.dispatchEvent(new Event(LANDING_CONNECT_EVENT)); });
    act(() => { window.dispatchEvent(new Event(LANDING_CONNECT_EVENT)); });
    expect(connectViews()).toHaveLength(1);
  });

  it("counts it when the form scrolls into view", () => {
    let seen: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: typeof seen) { seen = cb; }
        observe() {}
        disconnect() {}
      },
    );
    window.location.hash = "#get-started"; // opened by deep link, not by a Connect tap
    render(<LandingAuthIsland />);
    window.location.hash = "";
    expect(connectViews()).toHaveLength(0);
    act(() => { seen?.([{ isIntersecting: true }]); });
    expect(connectViews()).toHaveLength(1);
  });
});
