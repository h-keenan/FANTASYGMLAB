import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("@/lib/analytics", () => ({ trackUse: vi.fn(), trackFeatureUse: vi.fn() }));
const getSimLobbyOptions = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getSimLobbyOptions, setExperienceLevel: vi.fn().mockResolvedValue({ ok: true }), getMe: vi.fn().mockRejectedValue(new Error("offline")) } };
});
vi.mock("@/lib/publicPricing", async () => {
  const actual = await vi.importActual<typeof import("@/lib/publicPricing")>("@/lib/publicPricing");
  return { ...actual, fetchPublicBillingPlans: vi.fn().mockResolvedValue([]) };
});
vi.mock("@/components/ConnectModeTabs", () => ({ ConnectModeTabs: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

import { OnboardingCards } from "@/components/OnboardingCards";
import { resetOnboardingAnalytics } from "@/lib/onboardingAnalytics";

const next = () => fireEvent.click(screen.getByRole("button", { name: /^(get started|continue|next|finish)/i }));
/** Walks the steps the way a person does: the lobby read starts on the first step and has time to answer (or not) before the how to play step. */
async function walkToPractice() {
  next();
  await waitFor(() => expect(getSimLobbyOptions).toHaveBeenCalled());
  await act(async () => undefined);
  fireEvent.click(screen.getByRole("radio", { name: /beginner/i }));
  next();
  next(); // sports
  next(); // team
  next(); // roles
  next(); // how
}

const LOBBY_ON = { ok: true, reason: "", free_season_used: false, can_create: true, week_hours: [], default_week_hours: 48, team_counts: [8], default_teams: 8, name_max: 30, team_name_max: 30 };

describe("onboarding how to play step", () => {
  beforeEach(() => {
    getSimLobbyOptions.mockReset();
    push.mockReset();
    resetOnboardingAnalytics();
    window.localStorage.clear();
  });

  it("is the unchanged practice card while the lobbies are off (the server answers 404 or an unavailable reason)", async () => {
    getSimLobbyOptions.mockResolvedValue({ ok: false, reason: "sim_storage_unavailable" });
    render(<OnboardingCards onDone={vi.fn()} />);
    await walkToPractice();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Try a practice season");
    await waitFor(() => expect(getSimLobbyOptions).toHaveBeenCalled());
    expect(screen.getByTestId("onboarding-practice-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-mode")).toBeNull();
  });

  it("is the practice card when the read fails (offline, a server error)", async () => {
    getSimLobbyOptions.mockRejectedValue(new Error("offline"));
    render(<OnboardingCards onDone={vi.fn()} />);
    await walkToPractice();
    await waitFor(() => expect(getSimLobbyOptions).toHaveBeenCalled());
    expect(screen.getByTestId("onboarding-practice-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-mode")).toBeNull();
  });

  it("is the practice card for a signed out visitor (the lobby read answers 401)", async () => {
    getSimLobbyOptions.mockRejectedValue(Object.assign(new Error("Not signed in."), { status: 401 }));
    render(<OnboardingCards onDone={vi.fn()} />);
    await walkToPractice();
    await waitFor(() => expect(getSimLobbyOptions).toHaveBeenCalled());
    expect(screen.getByTestId("onboarding-practice-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-mode")).toBeNull();
  });

  it("does not swap the practice card for the choice when a slow answer arrives while the person is on it", async () => {
    let answer: (value: unknown) => void = () => undefined;
    getSimLobbyOptions.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    render(<OnboardingCards onDone={vi.fn()} />);
    await walkToPractice();
    expect(screen.getByTestId("onboarding-practice-cta")).toBeInTheDocument();
    await act(async () => {
      answer(LOBBY_ON);
    });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Try a practice season");
    expect(screen.getByTestId("onboarding-practice-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("onboarding-mode")).toBeNull();
  });

  it("becomes the choice when the lobbies are on, Start opens the real create page, and every old way stays in", async () => {
    getSimLobbyOptions.mockResolvedValue(LOBBY_ON);
    const done = vi.fn();
    render(<OnboardingCards onDone={done} />);
    await walkToPractice();
    expect(await screen.findByTestId("onboarding-mode")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("How do you want to play?");
    expect(screen.getByText("Start a league with friends")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Get started" })).toHaveAttribute("href", "/sim-lobby/new");
    expect(screen.getByText("Join with a code")).toBeInTheDocument();
    expect(screen.getByTestId("onboarding-mode-practice")).toHaveAttribute("href", "/gm-game?quickstart=1");
    // True words: real NFL players, made up Sim scores, one shared league. Nothing about copies, 2027 or real scores.
    expect(screen.getByText(/Real players, made up scores/)).toBeInTheDocument();
    expect(screen.getByTestId("practice-note").textContent).toMatch(/real NFL players/);
    expect(screen.getByTestId("practice-note").textContent).not.toMatch(/own copy|2027|Retry/);
    // "I already have a league" ends the cards: the page's own connect form is next.
    fireEvent.click(screen.getByTestId("onboarding-mode-have-league"));
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("I already have a league goes to the connect card when the cards carry it", async () => {
    getSimLobbyOptions.mockResolvedValue(LOBBY_ON);
    const done = vi.fn();
    render(<OnboardingCards onDone={done} connectSlot={<p>Connect form</p>} />);
    await walkToPractice();
    fireEvent.click(await screen.findByTestId("onboarding-mode-have-league"));
    expect(await screen.findByText("Connect form")).toBeInTheDocument();
    expect(done).not.toHaveBeenCalled();
  });

  it("Join with a code goes to the real invite page for that code", async () => {
    getSimLobbyOptions.mockResolvedValue(LOBBY_ON);
    render(<OnboardingCards onDone={vi.fn()} />);
    await walkToPractice();
    fireEvent.click(await screen.findByTestId("onboarding-mode-join"));
    const input = screen.getByLabelText("League code");
    fireEvent.change(input, { target: { value: "k7m-2qx" } });
    fireEvent.click(screen.getByRole("button", { name: "Find league" }));
    expect(push).toHaveBeenCalledWith("/join/K7M2QX");
  });

  it("draws the sport step as glass cards with the stadium look only when the lobbies are on", async () => {
    getSimLobbyOptions.mockResolvedValue(LOBBY_ON);
    render(<OnboardingCards onDone={vi.fn()} />);
    next();
    fireEvent.click(screen.getByRole("radio", { name: /beginner/i }));
    next();
    expect(await screen.findByTestId("onboarding-sports-cards")).toBeInTheDocument();
    expect(document.querySelector(".onboarding-shell--friends")).not.toBeNull();
    expect(screen.queryByText(/coming soon/i)).toBeNull();
  });

  it("keeps the flat sport list and look while off", async () => {
    getSimLobbyOptions.mockResolvedValue({ ok: false, reason: "sim_storage_unavailable" });
    render(<OnboardingCards onDone={vi.fn()} />);
    next();
    await waitFor(() => expect(getSimLobbyOptions).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("radio", { name: /beginner/i }));
    next();
    expect(screen.queryByTestId("onboarding-sports-cards")).toBeNull();
    expect(document.querySelector(".onboarding-shell--friends")).toBeNull();
    expect(screen.getByRole("list", { name: "Sports" })).toBeInTheDocument();
  });
});
