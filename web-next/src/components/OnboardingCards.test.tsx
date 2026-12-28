import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const trackUse = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ trackUse, trackFeatureUse: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, setExperienceLevel: vi.fn().mockResolvedValue({ ok: true }) } };
});
vi.mock("@/components/ConnectModeTabs", () => ({
  ConnectModeTabs: ({ children }: { children: React.ReactNode }) => <div data-testid="connect-mode-tabs">{children}</div>,
}));

import { OnboardingCards } from "./OnboardingCards";
import { api } from "@/lib/api";
import { FAVORITE_TEAM_KEY, readFavoriteTeam } from "@/lib/favoriteTeam";
import { resetOnboardingAnalytics } from "@/lib/onboardingAnalytics";
import { NFL_TEAMS, NEW_PATH_STEPS, ONBOARDING_CARDS } from "@/lib/onboardingFlow";

const calls = () => trackUse.mock.calls.map(([feature, action, opts]) => ({ feature, action, ...opts.props }));
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const next = () => fireEvent.click(screen.getByRole("button", { name: /^(continue|next|finish)/i }));

function chooseNew() {
  fireEvent.click(screen.getByRole("radio", { name: /i am new to this/i }));
  next();
}

describe("OnboardingCards", () => {
  beforeEach(() => {
    trackUse.mockClear();
    vi.mocked(api.setExperienceLevel).mockClear();
    resetOnboardingAnalytics();
    window.localStorage.clear();
  });

  it("portals to body and makes the page behind inert while open", () => {
    const page = document.createElement("div");
    document.body.appendChild(page);
    const { unmount } = render(<OnboardingCards onDone={vi.fn()} />);
    expect(page).toHaveAttribute("inert");
    unmount();
    expect(page).not.toHaveAttribute("inert");
    page.remove();
  });

  it("asks card 0 first and cannot continue until a path is chosen", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    expect(heading()).toBe(ONBOARDING_CARDS.level.title);
    expect(screen.getByRole("button", { name: /^continue$/i })).toBeDisabled();
    expect(document.querySelectorAll(".onboarding-dot")).toHaveLength(1);
    // A swipe never skips the question.
    const content = document.querySelector(".onboarding-content") as HTMLElement;
    fireEvent.touchStart(content, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(content, { changedTouches: [{ clientX: 100, clientY: 100 }] });
    expect(heading()).toBe(ONBOARDING_CARDS.level.title);
  });

  it("keeps Sign in and Skip pinned in the top bar of every card", () => {
    render(<OnboardingCards onDone={vi.fn()} onSignIn={vi.fn()} />);
    chooseNew();
    for (let i = 0; i < NEW_PATH_STEPS.length; i += 1) {
      const bar = document.querySelector(".onboarding-topbar") as HTMLElement;
      expect(bar.contains(screen.getByRole("button", { name: "Sign in" }))).toBe(true);
      expect(bar.contains(screen.getByRole("button", { name: "Skip" }))).toBe(true);
      expect(screen.queryByRole("button", { name: "Decide later" })).toBeNull();
      if (i < NEW_PATH_STEPS.length - 1) next();
    }
  });

  it("Sign in calls onSignIn and Skip leaves in one tap without saving a level", () => {
    const onDone = vi.fn();
    const onSignIn = vi.fn();
    render(<OnboardingCards onDone={onDone} onSignIn={onSignIn} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(api.setExperienceLevel).not.toHaveBeenCalled();
    expect(calls().find((c) => c.action === "skipped")).toMatchObject({ step: "level", step_index: 0 });
  });

  it("hides Sign in when the visitor is already signed in (no onSignIn)", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
    expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument();
  });

  it("new path maps to new_to_fantasy and walks team, roles, three how cards, practice, real", async () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    await waitFor(() => expect(api.setExperienceLevel).toHaveBeenCalledWith("new_to_fantasy"));
    expect(document.querySelectorAll(".onboarding-dot")).toHaveLength(NEW_PATH_STEPS.length);
    // chooseNew already moved to card 1.
    const seen: (string | null)[] = [heading()];
    for (let i = 2; i < NEW_PATH_STEPS.length; i += 1) {
      next();
      seen.push(heading());
    }
    expect(seen).toEqual(NEW_PATH_STEPS.slice(1).map((k) => ONBOARDING_CARDS[k].title));
    // Last card: the real-league guide is a live link to the guide page.
    expect(screen.getByTestId("onboarding-guide-link")).toHaveAttribute("href", "/start-your-first-league");
    expect(screen.getByTestId("onboarding-guide-link")).toHaveTextContent("Open the guide");
  });

  it("league path maps to advanced and shows the connect card with the slot", async () => {
    render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
    fireEvent.click(screen.getByRole("radio", { name: /i play in a league/i }));
    next();
    await waitFor(() => expect(api.setExperienceLevel).toHaveBeenCalledWith("advanced"));
    expect(heading()).toBe("Bring in your league");
    expect(screen.getByTestId("connect-mode-tabs")).toBeInTheDocument();
    expect(screen.getByText("REAL FORM")).toBeInTheDocument();
    expect(calls().find((c) => c.action === "path_selected")).toMatchObject({ experience: "expert" });
    // People with no league get an explicit way in.
    expect(screen.getByTestId("onboarding-connect-practice")).toHaveAttribute("href", "/gm-game?quickstart=1");
  });

  it("merges the three how-fantasy-works ideas into one card that also offers the practice season", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    next();
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.how.title);
    expect(screen.getByTestId("onboarding-how").children).toHaveLength(3);
    expect(screen.getByTestId("onboarding-how-practice")).toHaveAttribute("href", "/gm-game?quickstart=1");
  });

  it("league path without a slot finishes through a Connect my league button", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} />);
    fireEvent.click(screen.getByRole("radio", { name: /i play in a league/i }));
    next();
    fireEvent.click(screen.getByRole("button", { name: "Connect my league" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("team picker shows all 32 teams, remembers the pick locally, and falls back to the abbreviation", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    expect(heading()).toBe("Pick a team you like");
    expect(screen.getByText("Football")).toBeInTheDocument();
    expect(screen.getByText("More sports soon")).toBeInTheDocument();
    const grid = screen.getByRole("group", { name: "NFL teams" });
    expect(grid.querySelectorAll("button")).toHaveLength(32);
    expect(NFL_TEAMS).toHaveLength(32);

    const chiefs = screen.getByRole("button", { name: "Kansas City Chiefs" });
    fireEvent.click(chiefs);
    expect(chiefs).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(FAVORITE_TEAM_KEY)).toBe("KC");
    expect(readFavoriteTeam()).toBe("KC");
    expect(screen.getByRole("button", { name: "Continue with Chiefs" })).toBeInTheDocument();
    expect(calls().find((c) => c.action === "team_selected")).toEqual({ feature: "onboarding", action: "team_selected", step: "team", step_index: 1 });

    // A failed logo shows the abbreviation text instead of a broken image.
    const img = chiefs.querySelector("img") as HTMLImageElement;
    fireEvent.error(img);
    expect(chiefs.querySelector("img")).toBeNull();
    expect(chiefs.querySelectorAll("span")[0]).toHaveTextContent("KC");

    next();
    expect(screen.getByText(/shown for the Kansas City Chiefs/)).toBeInTheDocument();
  });

  it("shows one sentence-case anchor line and a segmented bar, with no caps eyebrow", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    expect(screen.getByText("Step 1 of 1")).toBeInTheDocument();
    expect(document.querySelector(".onboarding-eyebrow")).toBeNull();
    chooseNew();
    expect(screen.getByText(`Step 2 of ${NEW_PATH_STEPS.length}`)).toBeInTheDocument();
    // Segments up to and including the current step are filled.
    expect(document.querySelectorAll(".onboarding-dot--active")).toHaveLength(2);
  });

  it("marks the chosen team with a check badge and a confirm row", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    expect(screen.queryByTestId("onboarding-team-confirm")).toBeNull();
    const chiefs = screen.getByRole("button", { name: "Kansas City Chiefs" });
    fireEvent.click(chiefs);
    expect(chiefs.querySelector(".onboarding-team-check")).not.toBeNull();
    expect(screen.getByTestId("onboarding-team-confirm")).toHaveTextContent("Kansas City Chiefs");
    expect(screen.getByTestId("onboarding-team-confirm")).toHaveTextContent("Your starting team");
  });

  it("practice card links to the existing quick-start and fires practice_started", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    while (heading() !== "Try a practice season") next();
    const cta = screen.getByTestId("onboarding-practice-cta");
    expect(cta).toHaveAttribute("href", "/gm-game?quickstart=1");
    fireEvent.click(cta);
    expect(calls().find((c) => c.action === "practice_started")).toMatchObject({ step: "practice" });
    expect(window.localStorage.getItem("fgl:onboarding:carousel:device")).toBe("1");
  });

  it("Back returns and a revisit never double counts step_viewed; props stay on the allowlist", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    next();
    const viewed = calls().filter((c) => c.action === "step_viewed");
    expect(viewed.map((c) => c.step)).toEqual(["level", "team"]);
    expect(calls().filter((c) => c.action === "back")).toHaveLength(1);
    for (const c of calls()) {
      expect(Object.keys(c).every((k) => ["feature", "action", "step", "step_index", "experience"].includes(k))).toBe(true);
    }
  });

  it("finishing the last card calls onDone", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} />);
    chooseNew();
    while (heading() !== ONBOARDING_CARDS.real.title) next();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
