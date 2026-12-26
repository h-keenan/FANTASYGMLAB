import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BasketballContent } from "./BasketballContent";
import { api } from "@/lib/api";
import { game, pick, week } from "@/lib/basketballFixtures";

// The sheet names the weekday in the runner's own zone, so pin it: the test must not depend on where CI runs.
vi.hoisted(() => {
  process.env.TZ = "America/New_York";
});
const level = vi.hoisted(() => ({ value: "beginner" as string | null }));
vi.mock("@/context/ExperienceLevelContext", () => ({ useExperienceLevel: () => ({ level: level.value, setLevel: vi.fn() }) }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), trackUse: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, basketball: { getWeek: vi.fn(), keepPick: vi.fn(), changePick: vi.fn() } } };
});

const bb = () => api.basketball as unknown as { getWeek: ReturnType<typeof vi.fn>; keepPick: ReturnType<typeof vi.fn>; changePick: ReturnType<typeof vi.fn> };
const sample = () => week([pick("p1", "Jalen Okafor"), pick("p2", "Dario Tesfaye", { availability: "questionable", pos: "C" })]);

describe("BasketballContent", () => {
  beforeEach(() => {
    level.value = "beginner";
    vi.clearAllMocks();
  });

  it("shows nothing but the unavailable state when the flag is off", async () => {
    bb().getWeek.mockResolvedValue({ ok: false, reason: "not_available" });
    render(<BasketballContent />);
    expect(await screen.findByText("Basketball is not available yet")).toBeInTheDocument();
    expect(screen.queryByTestId("basketball-card")).toBeNull();
    expect(screen.queryByRole("button", { name: "Change, Jalen Okafor" })).toBeNull();
  });

  it("lists a card per player with the reason, the countdown, the Questionable chip and one Change button", async () => {
    bb().getWeek.mockResolvedValue(sample());
    render(<BasketballContent />);
    const cards = await screen.findAllByTestId("basketball-card");
    expect(cards).toHaveLength(2);
    expect(screen.getByText("2 players, 2 picks")).toBeInTheDocument();
    expect(within(cards[0]).getByText("Rested two days and he plays big minutes here.")).toBeInTheDocument();
    expect(within(cards[0]).getByText("Locks in 1d 3h")).toBeInTheDocument();
    expect(within(cards[1]).getByTestId("injury-chip")).toHaveAttribute("data-tone", "warning");
    expect(within(cards[0]).getAllByRole("button")).toHaveLength(1);
    expect(screen.queryByText("Auto")).toBeNull();
    expect(document.body.textContent).not.toMatch(/proj/i);
  });

  it("advanced users also see the Auto tag", async () => {
    level.value = "advanced";
    bb().getWeek.mockResolvedValue(sample());
    render(<BasketballContent />);
    await screen.findAllByTestId("basketball-card");
    expect(screen.getAllByText("Auto").length).toBe(2);
  });

  it("Keep our pick confirms through the API and closes the sheet", async () => {
    bb().getWeek.mockResolvedValue(sample());
    bb().keepPick.mockResolvedValue({ ok: true, reason: "", action: "keep", pick: pick("p1", "Jalen Okafor", { confirmed: true }) });
    render(<BasketballContent />);
    fireEvent.click(await screen.findByRole("button", { name: "Change, Jalen Okafor" }));
    const sheet = await screen.findByTestId("basketball-pick-sheet");
    expect(within(sheet).getByText("Why we picked Thursday")).toBeInTheDocument();
    expect(within(sheet).getByText("Our pick")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Keep our pick" }));
    await waitFor(() => expect(bb().keepPick).toHaveBeenCalledWith("p1"));
    await waitFor(() => expect(screen.queryByTestId("basketball-pick-sheet")).toBeNull());
  });

  it("Use my choice is off until another game is chosen, then changes the pick", async () => {
    bb().getWeek.mockResolvedValue(sample());
    const moved = pick("p1", "Jalen Okafor", { source: "user", game: game("p1-g2", "2027-01-08T00:30:00Z", { is_home: true, opponent_team_id: "MIA" }) });
    bb().changePick.mockResolvedValue({ ok: true, reason: "", action: "change", pick: moved });
    render(<BasketballContent />);
    fireEvent.click(await screen.findByRole("button", { name: "Change, Jalen Okafor" }));
    const sheet = await screen.findByTestId("basketball-pick-sheet");
    const use = within(sheet).getByRole("button", { name: "Use my choice" });
    expect(use).toBeDisabled();
    fireEvent.click(within(sheet).getAllByTestId("basketball-option")[1]);
    expect(use).toBeEnabled();
    fireEvent.click(use);
    await waitFor(() => expect(bb().changePick).toHaveBeenCalledWith("p1", "p1-g2"));
  });

  it("shows the server's sentence when a pick is refused and keeps the sheet open", async () => {
    bb().getWeek.mockResolvedValue(sample());
    bb().keepPick.mockResolvedValue({ ok: false, code: "pick_locked", reason: "pick_locked", error: "That game has already started, so this pick is locked." });
    render(<BasketballContent />);
    fireEvent.click(await screen.findByRole("button", { name: "Change, Jalen Okafor" }));
    fireEvent.click(within(await screen.findByTestId("basketball-pick-sheet")).getByRole("button", { name: "Keep our pick" }));
    expect(await screen.findByText("That game has already started, so this pick is locked.")).toBeInTheDocument();
    expect(screen.getByTestId("basketball-pick-sheet")).toBeInTheDocument();
  });

  it("draws locked, voided and postponed picks and the What happens when card, with one Change button only where a change is allowed", async () => {
    const postponed = game("pp", "2027-01-07T11:00:00Z", { status: "postponed", can_pick: false });
    bb().getWeek.mockResolvedValue(
      week([
        pick("p1", "Andre Kimura", { state: "locked", can_change: false, locks_in_seconds: null }),
        pick("p2", "Dario Tesfaye", { state: "voided", void_reason: "dnp", points: 0 }),
        pick("p3", "Sam Ortega", { state: "voided", void_reason: "late_scratch", can_change: false, options: [], points: 0 }),
        pick("p4", "Lena Park", { game: postponed, options: [postponed], reopened: true }),
      ]),
    );
    render(<BasketballContent />);
    const cards = await screen.findAllByTestId("basketball-card");
    expect(within(cards[0]).getByText("Locked")).toBeInTheDocument();
    expect(within(cards[0]).getByText("Tip-off passed. This pick cannot change.")).toBeInTheDocument();
    expect(within(cards[0]).queryByRole("button")).toBeNull();
    expect(within(cards[1]).getByText("Your Thu pick was voided")).toBeInTheDocument();
    expect(within(cards[1]).getByRole("button", { name: "Change, Dario Tesfaye" })).toBeInTheDocument();
    expect(within(cards[2]).getByText("0 points")).toBeInTheDocument();
    expect(within(cards[2]).queryByRole("button")).toBeNull();
    expect(within(cards[3]).getByText("This game was postponed")).toBeInTheDocument();
    const rules = within(screen.getByTestId("basketball-rules"));
    expect(rules.getByText("What happens when")).toBeInTheDocument();
    expect(rules.getByText("A game is postponed")).toBeInTheDocument();
  });

  it("renders the no-season and empty-squad states", async () => {
    bb().getWeek.mockResolvedValue({ ok: true, reason: "no_season", picks: [] });
    const { unmount } = render(<BasketballContent />);
    expect(await screen.findByText("No week to pick yet")).toBeInTheDocument();
    unmount();
    bb().getWeek.mockResolvedValue(week([]));
    render(<BasketballContent />);
    expect(await screen.findByText("No players on your squad yet")).toBeInTheDocument();
  });
});
