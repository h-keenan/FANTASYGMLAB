import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/analytics", () => ({ trackUse: vi.fn(), trackFeatureUse: vi.fn() }));
const getFriendOptions = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getFriendOptions, setExperienceLevel: vi.fn().mockResolvedValue({ ok: true }), getMe: vi.fn().mockRejectedValue(new Error("offline")) } };
});
vi.mock("@/lib/publicPricing", async () => {
  const actual = await vi.importActual<typeof import("@/lib/publicPricing")>("@/lib/publicPricing");
  return { ...actual, fetchPublicBillingPlans: vi.fn().mockResolvedValue([]) };
});
vi.mock("@/components/ConnectModeTabs", () => ({ ConnectModeTabs: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

import { OnboardingCards } from "@/components/OnboardingCards";
import { resetOnboardingAnalytics } from "@/lib/onboardingAnalytics";

const next = () => fireEvent.click(screen.getByRole("button", { name: /^(get started|continue|next|finish)/i }));
function walkToPractice() {
  next();
  next();
  fireEvent.click(screen.getByRole("radio", { name: /beginner/i }));
  next();
  next(); // team
  next(); // roles
  next(); // how
}

describe("onboarding how to play step", () => {
  beforeEach(() => {
    getFriendOptions.mockReset();
    resetOnboardingAnalytics();
    window.localStorage.clear();
  });

  it("is the unchanged practice card while friends leagues are unavailable (production today)", async () => {
    getFriendOptions.mockResolvedValue({ ok: false, reason: "friend_leagues_unavailable" });
    render(<OnboardingCards onDone={vi.fn()} />);
    walkToPractice();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Try a practice season");
    await waitFor(() => expect(getFriendOptions).toHaveBeenCalled());
    expect(screen.getByTestId("onboarding-practice-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-mode")).toBeNull();
  });

  it("becomes the three-way choice when the server says it is on, and keeps every old way in", async () => {
    getFriendOptions.mockResolvedValue({ ok: true, reason: "", can_create: true, why_not: "", age: null, team_counts: [8], default_teams: 8, rules: ["simple"], sports: ["football"], season: 2027, name_max: 30, team_name_max: 30, min_age: 13 });
    const done = vi.fn();
    render(<OnboardingCards onDone={done} />);
    walkToPractice();
    expect(await screen.findByTestId("onboarding-mode")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("How do you want to play?");
    expect(screen.getByText("Start a league with friends")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get started" })).toHaveAttribute("href", "/friends/new");
    expect(screen.getByText("Join with a code")).toBeInTheDocument();
    expect(screen.getByTestId("onboarding-mode-practice")).toHaveAttribute("href", "/gm-game?quickstart=1");
    expect(screen.getByText(/Practice first, real games in 2027/)).toBeInTheDocument();
    // "I already have a league" goes on to the existing connect card.
    fireEvent.click(screen.getByTestId("onboarding-mode-have-league"));
    expect(await screen.findByTestId("onboarding-guide-link")).toBeInTheDocument();
  });

  it("draws the sport step as glass cards with the stadium look only when friends leagues are on", async () => {
    getFriendOptions.mockResolvedValue({ ok: true, reason: "", can_create: true, why_not: "", age: null, team_counts: [8], default_teams: 8, rules: ["simple"], sports: ["football"], season: 2027, name_max: 30, team_name_max: 30, min_age: 13 });
    render(<OnboardingCards onDone={vi.fn()} />);
    next();
    expect(await screen.findByTestId("onboarding-sports-cards")).toBeInTheDocument();
    expect(document.querySelector(".onboarding-shell--friends")).not.toBeNull();
    expect(screen.getAllByText("Coming soon")).toHaveLength(3);
  });

  it("keeps the flat sport list and look while unavailable", async () => {
    getFriendOptions.mockResolvedValue({ ok: false, reason: "friend_leagues_unavailable" });
    render(<OnboardingCards onDone={vi.fn()} />);
    next();
    await waitFor(() => expect(getFriendOptions).toHaveBeenCalled());
    expect(screen.queryByTestId("onboarding-sports-cards")).toBeNull();
    expect(document.querySelector(".onboarding-shell--friends")).toBeNull();
    expect(screen.getByRole("group", { name: "Sports" })).toBeInTheDocument();
  });
});
