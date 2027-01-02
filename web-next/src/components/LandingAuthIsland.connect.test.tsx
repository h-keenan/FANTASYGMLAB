import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LandingAuthIsland } from "@/components/LandingAuthIsland";
import { useAuth } from "@/context/AuthContext";
import { trackUse } from "@/lib/analytics";
import { focusLandingField } from "@/lib/landingHeroField";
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
vi.mock("@/lib/landingHeroField", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/landingHeroField")>()), focusLandingField: vi.fn() }));
vi.mock("@/components/SignInForm", () => ({ SignInForm: () => <div>SignInForm</div> }));

// 2027-01-01: the form is in the hero, so the event says so (item_kind=hero_form) and is not comparable with the older counts.
const STEP_VIEWED_CONNECT = ["onboarding", "step_viewed", { props: { step: "connect", step_index: 2, item_kind: "hero_form" } }];
const connectViews = () => vi.mocked(trackUse).mock.calls.filter((c) => JSON.stringify(c) === JSON.stringify(STEP_VIEWED_CONNECT));

// The default front door is "connect". The connect form is in the hero from the first paint (no tour before it, nothing collapsed),
// and the funnel's connect step_viewed fires when that form is actually seen (on screen).
describe("LandingAuthIsland signed-out connect door", () => {
  beforeEach(() => {
    localStorage.clear();
    resetOnboardingAnalytics();
    vi.mocked(trackUse).mockClear();
    vi.mocked(useAuth).mockReturnValue({ session: null, loading: false } as unknown as ReturnType<typeof useAuth>);
    vi.stubGlobal("IntersectionObserver", undefined);
  });

  // 2027-01-01: the connect form is the hero itself, not a collapsed section that opens on a tap.
  it("shows the connect form at once, with no stacked duplicate connect section and no tour", async () => {
    render(<LandingAuthIsland />);
    expect(screen.getByTestId("connect-hero")).toBeInTheDocument();
    expect(await screen.findByText("SleeperImportForm")).toBeInTheDocument();
    expect(screen.queryByText("OnboardingCards")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Connect your league" })).toBeNull();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  });

  it("the header's Log in opens a pop-up over the page and closes again", async () => {
    render(<LandingAuthIsland />);
    act(() => { window.dispatchEvent(new Event(LANDING_SIGNIN_EVENT)); });
    const popup = screen.getByRole("dialog", { name: "Log in" });
    await waitFor(() => expect(popup).toHaveTextContent("SignInForm"));
    fireEvent.keyDown(popup, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Log in" })).toBeNull();
    expect(screen.getByTestId("connect-hero")).toBeInTheDocument();
  });

  it("puts the cursor in the field on a #get-started link, once per arrival", () => {
    vi.mocked(focusLandingField).mockClear();
    window.location.hash = "#get-started";
    render(<LandingAuthIsland />);
    window.location.hash = "";
    expect(screen.getByTestId("connect-hero")).toBeInTheDocument();
    expect(focusLandingField).toHaveBeenCalledTimes(1);
  });

  it("does not steal focus on a plain visit", () => {
    vi.mocked(focusLandingField).mockClear();
    render(<LandingAuthIsland />);
    expect(focusLandingField).not.toHaveBeenCalled();
  });

  it("the sticky button's event takes the person back to the field", () => {
    vi.mocked(focusLandingField).mockClear();
    render(<LandingAuthIsland />);
    act(() => { window.dispatchEvent(new Event(LANDING_CONNECT_EVENT)); });
    expect(focusLandingField).toHaveBeenCalledTimes(1);
  });

  it("a #sign-in link opens the pop-up; closing it drops the hash, and a second link opens it again", () => {
    window.location.hash = "#sign-in";
    render(<LandingAuthIsland />);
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

  it("counts the connect step viewed once the visitor chose Connect (the CTA event), and only once", () => {
    vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
    render(<LandingAuthIsland />);
    expect(connectViews()).toHaveLength(0); // on the page but not yet on screen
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
    render(<LandingAuthIsland />);
    expect(connectViews()).toHaveLength(0);
    act(() => { seen?.([{ isIntersecting: true }]); });
    expect(connectViews()).toHaveLength(1);
  });
});
