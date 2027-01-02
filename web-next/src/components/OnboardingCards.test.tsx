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
    const sample = screen.getByTestId("onboarding-welcome-sample");
    expect(sample).toHaveTextContent("Sample lineup");
    expect(within(sample).getByText("Cole Hart")).toBeInTheDocument();
    expect(within(sample).getByText("Miles Dorsey")).toBeInTheDocument();
    expect(within(sample).getByText("Tate Brennan")).toBeInTheDocument();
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
    next(); // team -> how
    const left = heading();
    expect(left).toBe(ONBOARDING_CARDS.how.title);
    first.unmount();

    render(<OnboardingCards onDone={vi.fn()} />);
    expect(heading()).toBe(left);
    // The level question is not asked again: Back walks through the cards of the answered path.
    expect(progressMax()).toBe(BEGINNER_STEPS.length - 1);
  });

  it("a place saved by an older build on a step that no longer exists lands on the card that replaced it, never a crash", () => {
    const key = "fgl:onboarding:resume:device";
    const cases: [string, string, string][] = [
      ["beginner", "sports", ONBOARDING_CARDS.team.title],
      ["beginner", "roles", ONBOARDING_CARDS.how.title],
      ["beginner", "practice", ONBOARDING_CARDS.start.title],
      ["advanced", "team", ONBOARDING_CARDS.plans.title],
    ];
    for (const [path, step, title] of cases) {
      window.localStorage.setItem(key, JSON.stringify({ path, step }));
      const { unmount } = render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
      expect(heading()).toBe(title);
      // Not stuck: Back and Skip still work from there.
      expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument();
      unmount();
    }
    // A step nothing maps to starts fresh.
    window.localStorage.setItem(key, JSON.stringify({ path: "beginner", step: "nonsense" }));
    render(<OnboardingCards onDone={vi.fn()} />);
    expect(heading()).toBe(ONBOARDING_CARDS.welcome.title);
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

  it("Beginner maps to new_to_fantasy and walks team, how, plans, start, then the connect card (a sub-step, not counted)", async () => {
    render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
    chooseNew();
    await waitFor(() => expect(api.setExperienceLevel).toHaveBeenCalledWith("new_to_fantasy"));
    expect(progressMax()).toBe(BEGINNER_STEPS.length - 1);
    const seen: (string | null)[] = [heading()];
    next(); // team -> how
    seen.push(heading());
    next(); // how -> plans
    seen.push(heading());
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    seen.push(heading());
    expect(seen).toEqual(["team", "how", "plans", "start"].map((k) => ONBOARDING_CARDS[k as keyof typeof ONBOARDING_CARDS].title));
    // The last counted step: the bar is full, and both ways in are one tap.
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(BEGINNER_STEPS.length - 1));
    expect(screen.getByTestId("onboarding-start-practice")).toHaveAttribute("href", "/gm-game?quickstart=1");
    // The guide moved here from the connect card.
    expect(screen.getByTestId("onboarding-guide-link")).toHaveAttribute("href", "/start-your-first-league");
    fireEvent.click(screen.getByRole("button", { name: "Connect my league" }));
    expect(heading()).toBe("Connect your league");
    expect(screen.getByText("REAL FORM")).toBeInTheDocument();
    // The sample league stays one tap from the connect card (one quiet link, no tab row), and the bar does not grow.
    expect(screen.getByTestId("sample-league-button")).toBeInTheDocument();
    expect(screen.queryByTestId("connect-mode-tabs")).toBeNull();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(BEGINNER_STEPS.length - 1));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(heading()).toBe(ONBOARDING_CARDS.start.title);
  });

  it("the animated field, the light sweep and the teal glow sit behind the steps, hidden from screen readers", () => {
    render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
    for (const name of ["onboarding-field", "onboarding-sweep", "onboarding-glow"]) {
      const el = document.querySelector(`.${name}`);
      expect(el).not.toBeNull();
      expect(el).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("Advanced maps to advanced and goes plans, connect: no team and no teaching cards", async () => {
    render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
    chooseAdvanced();
    await waitFor(() => expect(api.setExperienceLevel).toHaveBeenCalledWith("advanced"));
    expect(progressMax()).toBe(ADVANCED_STEPS.length);
    expect(heading()).toBe(ONBOARDING_CARDS.plans.title);
    expect(screen.queryByRole("group", { name: "NFL teams" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    expect(heading()).toBe("Connect your league");
    expect(screen.queryByTestId("connect-mode-tabs")).toBeNull();
    expect(screen.getByText("REAL FORM")).toBeInTheDocument();
    expect(calls().find((c) => c.action === "path_selected")).toMatchObject({ experience: "expert" });
    expect(screen.getByTestId("sample-league-button")).toBeInTheDocument();
  });

  it("plans: Free next to Pro, only the plans the server returns with their prices, no trial, Best value only on yearly", async () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseAdvanced();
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
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText(/\$\d/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Subscribe to Pro" })).toBeNull();
    fetchPlans.mockResolvedValue(PRO_PLANS);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("$24.99")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    expect(heading()).toBe("Connect your league");
  });

  it("how: one made-up game becomes points, labelled as a sample, with the chosen team on the player", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    fireEvent.click(screen.getByRole("button", { name: "Kansas City Chiefs" }));
    next();
    expect(heading()).toBe(ONBOARDING_CARDS.how.title);
    const how = screen.getByTestId("onboarding-how");
    expect(how).toHaveTextContent("Sample");
    expect(how).toHaveTextContent("Cole Hart");
    expect(how).toHaveTextContent("96 receiving yards");
    expect(how).toHaveTextContent("+9.6");
    expect(how).toHaveTextContent("+6.0");
    expect(how).toHaveTextContent("15.6");
    expect(how).toHaveTextContent("KC");
    for (const spot of ["QB", "RB", "WR", "TE"]) expect(within(how).getAllByText(spot).length).toBeGreaterThan(0);
    // The practice link moved to the start step.
    expect(screen.queryByTestId("onboarding-how-practice")).toBeNull();
  });

  it("without a slot the plans card is the last one: the page behind has the connect form, so nothing only points at it", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} />);
    chooseAdvanced();
    expect(progressMax()).toBe(ADVANCED_STEPS.length - 1);
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("team picker shows all 32 teams, remembers the pick locally, and draws our own helmets", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    expect(heading()).toBe("Pick a team you like");
    const grid = screen.getByRole("group", { name: "NFL teams" });
    expect(grid.querySelectorAll("button")).toHaveLength(32);
    expect(NFL_TEAMS).toHaveLength(32);

    const chiefs = screen.getByRole("button", { name: "Kansas City Chiefs" });
    fireEvent.click(chiefs);
    expect(chiefs).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(FAVORITE_TEAM_KEY)).toBe("KC");
    expect(readFavoriteTeam()).toBe("KC");
    expect(screen.getByRole("button", { name: "Continue with Chiefs" })).toBeInTheDocument();
    expect(calls().find((c) => c.action === "team_selected")).toEqual({ feature: "onboarding", action: "team_selected", step: "team", step_index: 2 });

    // Our own helmet for every team: no NFL logo is ever loaded.
    expect(grid.querySelectorAll("[data-testid=team-helmet]")).toHaveLength(32);
    expect(grid.querySelector("img")).toBeNull();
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

  it("marks the chosen team with a selected state, and the button names it", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    expect(screen.getByRole("button", { name: "Continue" })).toBeInTheDocument();
    const chiefs = screen.getByRole("button", { name: "Kansas City Chiefs" });
    fireEvent.click(chiefs);
    expect(chiefs).toHaveAttribute("aria-pressed", "true");
    expect(chiefs).toHaveClass("onboarding-team--selected");
    expect(screen.getByRole("button", { name: "Continue with Chiefs" })).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-team-confirm")).toBeNull();
  });

  it("start: Start a practice season links to the existing quick-start and fires practice_started; Connect my league opens connect", () => {
    render(<OnboardingCards onDone={vi.fn()} connectSlot={<div>REAL FORM</div>} />);
    chooseNew();
    next(); // team -> how
    next(); // how -> plans
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    expect(heading()).toBe(ONBOARDING_CARDS.start.title);
    expect(screen.getByTestId("onboarding-start-sample")).toHaveTextContent("Start Cole Hart");
    expect(screen.getByTestId("onboarding-start-sample")).toHaveTextContent("7.4 more points");
    const cta = screen.getByTestId("onboarding-start-practice");
    expect(cta).toHaveTextContent("Start a practice season");
    expect(cta).toHaveAttribute("href", "/gm-game?quickstart=1");
    fireEvent.click(cta);
    expect(calls().find((c) => c.action === "practice_started")).toMatchObject({ step: "start" });
    expect(window.localStorage.getItem("fgl:onboarding:carousel:device")).toBe("1");
  });

  it("every step opens at its top, not where the last one was scrolled to", () => {
    const { container } = render(<OnboardingCards onDone={vi.fn()} />);
    const scroller = () => container.querySelector<HTMLElement>(".onboarding-scroll")!;
    chooseNew();
    scroller().scrollTop = 240;
    next();
    expect(scroller().scrollTop).toBe(0);
  });

  it("start without a connect card on the page: Connect my league ends the cards so the page's own form is next", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} />);
    chooseNew();
    next(); // team -> how
    next(); // how -> plans
    fireEvent.click(screen.getByRole("button", { name: "Continue with Free" }));
    fireEvent.click(screen.getByRole("button", { name: "Connect my league" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("Back returns and a revisit never double counts step_viewed; props stay on the allowlist", () => {
    render(<OnboardingCards onDone={vi.fn()} />);
    chooseNew();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    next();
    const viewed = calls().filter((c) => c.action === "step_viewed");
    expect(viewed.map((c) => c.step)).toEqual(["welcome", "level", "team"]);
    expect(calls().filter((c) => c.action === "back")).toHaveLength(1);
    for (const c of calls()) {
      expect(Object.keys(c).every((k) => ["feature", "action", "step", "step_index", "experience"].includes(k))).toBe(true);
    }
  });

  it("Skip on the plans card leaves in one tap and never blocks", () => {
    const onDone = vi.fn();
    render(<OnboardingCards onDone={onDone} />);
    chooseAdvanced();
    expect(heading()).toBe(ONBOARDING_CARDS.plans.title);
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
