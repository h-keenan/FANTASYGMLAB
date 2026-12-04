import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LandingAuthIsland } from "@/components/LandingAuthIsland";
import { useAuth } from "@/context/AuthContext";
import { trackUse } from "@/lib/analytics";
import { LANDING_CONNECT_EVENT } from "@/lib/landingSample";
import { resetOnboardingAnalytics } from "@/lib/onboardingAnalytics";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: vi.fn() } }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/components/OnboardingCarousel", () => ({ OnboardingCarousel: () => <div>OnboardingCarousel</div> }));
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

  it("shows the connect form (not the quiz) to a first-time signed-out visitor, under an h2 so the page keeps one h1", () => {
    render(<LandingAuthIsland />);
    expect(screen.getByTestId("connect-hero")).toBeInTheDocument();
    expect(screen.queryByText("OnboardingCarousel")).toBeNull();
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
    render(<LandingAuthIsland />);
    expect(connectViews()).toHaveLength(0);
    act(() => { seen?.([{ isIntersecting: true }]); });
    expect(connectViews()).toHaveLength(1);
  });
});
