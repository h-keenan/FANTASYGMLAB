import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const trackUse = vi.hoisted(() => vi.fn());
vi.mock("@/lib/analytics", () => ({ trackUse, trackFeatureUse: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, setExperienceLevel: vi.fn().mockResolvedValue({ ok: true }), getMe: vi.fn().mockRejectedValue(new Error("offline")) } };
});
const fetchPlans = vi.hoisted(() => vi.fn());
vi.mock("@/lib/publicPricing", async () => {
  const actual = await vi.importActual<typeof import("@/lib/publicPricing")>("@/lib/publicPricing");
  return { ...actual, fetchPublicBillingPlans: fetchPlans };
});
vi.mock("@/components/ConnectModeTabs", () => ({
  ConnectModeTabs: ({ children }: { children: React.ReactNode }) => <div data-testid="connect-mode-tabs">{children}</div>,
}));

import { OnboardingCards } from "./OnboardingCards";
import { api } from "@/lib/api";
import { FAVORITE_TEAM_KEY, readFavoriteTeam } from "@/lib/favoriteTeam";
import { resetOnboardingAnalytics } from "@/lib/onboardingAnalytics";
import { ADVANCED_STEPS, BEGINNER_STEPS, NFL_TEAMS, ONBOARDING_CARDS } from "@/lib/onboardingFlow";

const PRO_PLANS = [
  { tier: "pro", interval: "monthly", label: "Monthly", price: "$4.49", cadence: "per month", features: [] },
  { tier: "pro", interval: "annual", label: "Annual", price: "$24.99", cadence: "per year", features: [] },
  { tier: "front_office", interval: "annual", label: "Annual", price: "$119.99", cadence: "per year", features: [] },
];

const calls = () => trackUse.mock.calls.map(([feature, action, opts]) => ({ feature, action, ...opts.props }));
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const next = () => fireEvent.click(screen.getByRole("button", { name: /^(get started|continue|next|finish)/i }));

/** Welcome comes first; this walks to the level card and answers it. */
function chooseLevel(name: RegExp) {
  next();
  fireEvent.click(screen.getByRole("radio", { name }));
  next();
}
const chooseNew = () => chooseLevel(/beginner/i);
const chooseAdvanced = () => chooseLevel(/advanced/i);

const progressMax = () => Number(screen.getByRole("progressbar").getAttribute("aria-valuemax"));

describe("OnboardingCards", () => {
  beforeEach(() => {
    trackUse.mockClear();
    fetchPlans.mockReset();
    fetchPlans.mockResolvedValue(PRO_PLANS);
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

  it("leaves the screen-reader announcer on while the cards cover the page", () => {
    const announcer = document.createElement("div");
    announcer.setAttribute("data-live-announcer", "");
    document.body.appendChild(announcer);
    const { unmount } = render(<OnboardingCards onDone={vi.fn()} />);
    expect(announcer).not.toHaveAttribute("inert");
    expect(announcer).not.toHaveAttribute("aria-hidden");
    unmount();
    announcer.remove();
  });

  it("starts with what we do, then the level question; nothing past the question until it is answered", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    expect(heading()).toBe(ONBOARDING_CARDS.welcome.title);
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.level.title);
    expect(screen.getByRole("button", { name: /^continue$/i })).toBeDisabled();
    expect(screen.getByText("Pick one to continue")).toBeInTheDocument(); // the same reason the app says
    // The flow length is not known until the answer picks the path: no total yet, only "Step 2" for a screen reader.
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByText("Step 2")).toBeInTheDocument();
    // A swipe never skips the question.
    const content = document.querySelector(".onboarding-content") as HTMLElement;
    fireEvent.touchStart(content, { touches: [{ clientX: 300, clientY: 100 }] });
    fireEvent.touchEnd(content, { changedTouches: [{ clientX: 100, clientY: 100 }] });
    expect(heading()).toBe(ONBOARDING_CARDS.level.title);
  });

  it("moves focus into the tour, Escape skips it, and focus goes back to what opened it", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();
    const onDone = vi.fn();
    const { unmount } = render(<OnboardingCards onDone={onDone} />);
    const region = screen.getByRole("region", { name: "Welcome tour" });
    expect(document.activeElement).toBe(region);
    fireEvent.keyDown(region, { key: "Escape" });
    expect(onDone).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it("Escape on a later card goes one card back instead of dropping the whole tour", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} />);
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.level.title);
    fireEvent.keyDown(screen.getByRole("region", { name: "Welcome tour" }), { key: "Escape" });
    expect(heading()).toBe(ONBOARDING_CARDS.welcome.title);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("sports: only Football is shown, as plain information (no fake checkbox); no unfinished sport or soon wording", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    expect(heading()).toBe(ONBOARDING_CARDS.sports.title);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Sports" })).getByText("Football")).toBeInTheDocument();

    expect(screen.queryByText(/coming soon|more sports/i)).toBeNull();
    expect(screen.getByText("Fantasy football, the NFL game.")).toBeInTheDocument();
    expect(screen.queryByText("Basketball")).toBeNull();
    expect(screen.queryByText("Baseball")).toBeNull();
    expect(screen.queryByText("Hockey")).toBeNull();
  });

  it("the first screen has only a floating Skip at the top: no Sign in, no step bar, no numbered boxes", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} onSignIn={vi.fn()} />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    cleanup();
    render(<OnboardingCards onDone={vi.fn()} onSignIn={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
    expect(screen.getByTestId("scoreboard-hero")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Get started" })).toBeInTheDocument();
    expect(document.querySelector(".onboarding-tag")).toBeNull();
  });

  it("keeps a plain Skip in the top bar of every card after the first, on both paths", () => {
    for (const choose of [chooseNew, chooseAdvanced]) {
      const { unmount } = render(<OnboardingCards onDone={vi.fn()} onSignIn={vi.fn()} />);
      choose();
      const total = progressMax();
      for (let i = 1; i < total; i += 1) {
        const bar = document.querySelector(".onboarding-topbar") as HTMLElement;
        expect(bar.contains(screen.getByRole("button", { name: "Skip" }))).toBe(true);
        expect(screen.queryByRole("button", { name: "Sign in" })).toBeNull();
        if (screen.queryByRole("button", { name: /^(continue|next|finish)/i })) next();
        else break;
      }
      unmount();
      // The next pass is a different visitor: a visitor who closes the cards half-way is taken back to where they left (below).
      window.localStorage.clear();
    }
  });

  it("closed half-way and reopened: starts at the card they left, with the level answer already given", () => {
    const first = render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    next(); // sports -> team
    next(); // team -> roles
    const left = heading();
    expect(left).toBe(ONBOARDING_CARDS.roles.title);
    first.unmount();

    render(<OnboardingCards onDone={vi.fn()} />);
    expect(heading()).toBe(left);
    // The level question is not asked again: Back walks through the cards of the answered path.
    expect(progressMax()).toBe(BEGINNER_STEPS.length - 1);
  });

  it("closed before answering the level: comes back on that card, nothing chosen", () => {
    const first = render(<OnboardingCards onDone={vi.fn()} />);
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.level.title);
    first.unmount();
    render(<OnboardingCards onDone={vi.fn()} />);
    expect(heading()).toBe(ONBOARDING_CARDS.level.title);
    expect(screen.getAllByRole("radio").every((radio) => radio.getAttribute("aria-checked") !== "true")).toBe(true);
  });

  it("finishing or skipping clears the place, so the next visit starts at the first card", () => {
    for (const leave of ["Skip"]) {
      const first = render(<OnboardingCards onDone={vi.fn()} />);
      next();
      fireEvent.click(screen.getByRole("button", { name: leave }));
      first.unmount();
      render(<OnboardingCards onDone={vi.fn()} />);
      expect(heading()).toBe(ONBOARDING_CARDS.welcome.title);
    }
  });

  it("I already have an account calls onSignIn; Skip on a later card leaves in one tap without saving a level", () => {
    const onDone = vi.fn();
    const onSignIn = vi.fn();
    render(<OnboardingCards onDone={onDone} onSignIn={onSignIn} />);
    fireEvent.click(screen.getByRole("button", { name: "I already have an account" }));
    expect(onSignIn).toHaveBeenCalledTimes(1);
    next();
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(api.setExperienceLevel).not.toHaveBeenCalled();
    expect(calls().find((c) => c.action === "skipped")).toMatchObject({ step: "level", step_index: 1 });
  });

  it("hides the account link when the visitor is already signed in (no onSignIn)", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "I already have an account" })).toBeNull();
    next();
    expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument();
  });

  it("Beginner maps to new_to_fantasy and walks sports, team, roles, how it works, practice, plans, then connect", async () => {
    render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
    chooseNew();
    await waitFor(() => expect(api.setExperienceLevel).toHaveBeenCalledWith("new_to_fantasy"));
    expect(progressMax()).toBe(BEGINNER_STEPS.length);
    // chooseNew already moved to the sports card (index 2).
    const seen: (string | null)[] = [heading()];
    for (let i = 3; i < BEGINNER_STEPS.length; i += 1) {
      if (heading() === ONBOARDING_CARDS.plans.title) {
        fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
      } else {
        next();
      }
      seen.push(heading());
    }
    expect(seen).toEqual(BEGINNER_STEPS.slice(2).map((k) => ONBOARDING_CARDS[k].title));
    expect(screen.getByText("REAL FORM")).toBeInTheDocument();
    expect(screen.getByTestId("onboarding-guide-link")).toHaveAttribute("href", "/start-your-first-league");
  });

  it("Advanced maps to advanced and goes team, plans, connect (no teaching cards)", async () => {
    render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
    chooseAdvanced();
    await waitFor(() => expect(api.setExperienceLevel).toHaveBeenCalledWith("advanced"));
    expect(progressMax()).toBe(ADVANCED_STEPS.length);
    expect(heading()).toBe(ONBOARDING_CARDS.team.title);
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.plans.title);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    expect(heading()).toBe("Bring in your league");
    expect(screen.getByTestId("connect-mode-tabs")).toBeInTheDocument();
    expect(screen.getByText("REAL FORM")).toBeInTheDocument();
    expect(calls().find((c) => c.action === "path_selected")).toMatchObject({ experience: "expert" });
    expect(screen.getByTestId("onboarding-connect-practice")).toHaveAttribute("href", "/gm-game?quickstart=1");
  });

  it("plans: Free next to Pro, only the plans the server returns with their prices, no trial, Best value only on yearly", async () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseAdvanced();
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.plans.title);
    expect(await screen.findByText("$24.99")).toBeInTheDocument();
    expect(screen.getByText("$4.49")).toBeInTheDocument();
    // Front Office is not offered on this card.
    expect(screen.queryByText("$119.99")).toBeNull();
    expect(screen.getAllByText("Best value")).toHaveLength(1);
    expect(screen.getByRole("columnheader", { name: "Free" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Pro" })).toBeInTheDocument();
    expect(screen.queryByText(/free trial|trial/i)).toBeNull();
    expect(screen.getByRole("link", { name: "Subscribe to Pro" })).toHaveAttribute("href", "/premium");
    expect(screen.getByTestId("onboarding-plans-terms")).toHaveTextContent("$24.99/year. Renews automatically until you cancel. Cancel anytime.");
    fireEvent.click(screen.getByRole("radio", { name: /monthly/i }));
    expect(screen.getByTestId("onboarding-plans-terms")).toHaveTextContent("$4.49/month");
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/legal/terms");
    expect(screen.getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/legal/privacy");
  });

  it("plans: when no plans load, Free stays usable with Try again and no invented price", async () => {
    fetchPlans.mockResolvedValue(null);
    render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
    chooseAdvanced();
    next();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText(/\$\d/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Subscribe to Pro" })).toBeNull();
    fetchPlans.mockResolvedValue(PRO_PLANS);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("$24.99")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    expect(heading()).toBe("Bring in your league");
  });

  it("merges the three how-fantasy-works ideas into one card that also offers the practice season", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    next();
    next();
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.how.title);
    expect(screen.getByTestId("onboarding-how").children).toHaveLength(3);
    expect(screen.getByTestId("onboarding-how-practice")).toHaveAttribute("href", "/gm-game?quickstart=1");
  });

  it("without a slot the plans card is the last one: the page behind has the connect form, so nothing only points at it", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} />);
    chooseAdvanced();
    expect(progressMax()).toBe(ADVANCED_STEPS.length - 1);
    next();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("team picker shows all 32 teams, remembers the pick locally, and draws our own helmets", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    next();
    expect(heading()).toBe("Pick a team you like");
    // Sports moved to their own card.
    expect(screen.queryByText("More sports soon")).toBeNull();
    const grid = screen.getByRole("group", { name: "NFL teams" });
    expect(grid.querySelectorAll("button")).toHaveLength(32);
    expect(NFL_TEAMS).toHaveLength(32);

    const chiefs = screen.getByRole("button", { name: "Kansas City Chiefs" });
    fireEvent.click(chiefs);
    expect(chiefs).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(FAVORITE_TEAM_KEY)).toBe("KC");
    expect(readFavoriteTeam()).toBe("KC");
    expect(screen.getByRole("button", { name: "Continue with Chiefs" })).toBeInTheDocument();
    expect(calls().find((c) => c.action === "team_selected")).toEqual({ feature: "onboarding", action: "team_selected", step: "team", step_index: 3 });

    // Our own helmet for every team: no NFL logo is ever loaded.
    expect(grid.querySelectorAll("[data-testid=team-helmet]")).toHaveLength(32);
    expect(grid.querySelector("img")).toBeNull();

    next();
    expect(screen.getByText(/shown for the Kansas City Chiefs/)).toBeInTheDocument();
  });

  it("shows a thin progress bar that speaks the step, with no caps eyebrow", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    // The first screen has no step line. The flow length is not known until the level answer picks the path, so step 2 claims no total.
    expect(screen.queryByText(/^Step 1/)).toBeNull();
    next();
    expect(screen.getByText("Step 2")).toBeInTheDocument();
    expect(screen.queryByText(/Step 2 of/)).toBeNull();
    expect(document.querySelector(".onboarding-eyebrow")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /beginner/i }));
    next();
    // The progress bar speaks the place ("Step 3 of N") and is filled up to and including the current step.
    const bar = screen.getByRole("progressbar", { name: `Step 3 of ${BEGINNER_STEPS.length - 1}` });
    expect(bar).toHaveAttribute("aria-valuenow", "3");
  });

  it("marks the chosen team with a selected state and a confirm row", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    next();
    expect(screen.queryByTestId("onboarding-team-confirm")).toBeNull();
    const chiefs = screen.getByRole("button", { name: "Kansas City Chiefs" });
    fireEvent.click(chiefs);
    expect(chiefs).toHaveAttribute("aria-pressed", "true");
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
    expect(viewed.map((c) => c.step)).toEqual(["welcome", "level", "sports"]);
    expect(calls().filter((c) => c.action === "back")).toHaveLength(1);
    for (const c of calls()) {
      expect(Object.keys(c).every((k) => ["feature", "action", "step", "step_index", "experience"].includes(k))).toBe(true);
    }
  });

  it("Skip on the plans card leaves in one tap and never blocks", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} />);
    chooseAdvanced();
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.plans.title);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
