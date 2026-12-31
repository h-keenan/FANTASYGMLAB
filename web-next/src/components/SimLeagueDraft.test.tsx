import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DraftRoom, RoomPlayer, RoomPick, RoomTeam } from "@/lib/simLeagueDraft";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const apiMock = vi.hoisted(() => ({
  getLeagueDraft: vi.fn(),
  pollLeagueDraft: vi.fn(),
  leagueDraftPick: vi.fn(),
  leagueDraftQueue: vi.fn(),
  leagueDraftAuto: vi.fn(),
  leagueDraftCommand: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLeagueDraft } from "./SimLeagueDraft";

const player = (id: string, name: string, pos: RoomPlayer["pos"] = "RB", extra: Partial<RoomPlayer> = {}): RoomPlayer => ({ id, name, pos, team: "AAA", age: 24, projection: 11, bye_week: 7, fits: true, ...extra });
const team = (id: string, name: string, extra: Partial<RoomTeam> = {}): RoomTeam => ({ team_id: id, name, is_you: false, is_person: true, is_ai: false, label: null, here: true, auto: false, picks_made: 0, ...extra });
const NOW = Math.floor(Date.now() / 1000);

function room(over: Partial<DraftRoom> = {}): DraftRoom {
  const picks: RoomPick[] = [{ n: 1, round: 1, pick_in_round: 1, team_id: "a", player: player("p1", "Jordan Vale"), auto: false, value_over_adp: 2 }];
  return {
    ok: true,
    reason: "",
    state: "live",
    opened: true,
    seq: 4,
    picks_made: 1,
    picks_total: 6,
    clock: { pick: 2, round: 1, pick_in_round: 2, team_id: "b", ends_at: NOW + 60, ends_at_iso: null, seconds_left: 60, paused_seconds_left: null, seconds: 90, time_added: false, short_clock: false },
    now: NOW,
    draft: { seconds: 90, start_at: "2027-08-29T00:00:00Z", start_text: "Saturday, Aug 28 at 8:00 PM ET", text: "Live draft", slots: ["RB", "WR"] as never, rounds: 2, roster_limit: 4, bench: 2 },
    teams: [team("a", "Harbor Hawks"), team("b", "Night Owls", { is_you: true }), team("c", "Empty Seat", { is_ai: true, is_person: false, label: "AI GM", here: null })],
    order: [{ pick: 1, team_id: "a", name: "Harbor Hawks" }, { pick: 2, team_id: "b", name: "Night Owls" }, { pick: 3, team_id: "c", name: "Empty Seat" }],
    picks,
    next: [],
    you: { team_id: "b", auto: false, missed_in_a_row: 0, on_the_clock: true, roster: [], counts: {}, needs: ["RB"], flex_open: 0 },
    my_queue: [],
    best: { items: [player("p9", "Casey Runner"), player("p8", "Drew Catcher", "WR")], total: 40, page: 1, page_size: 5 },
    commissioner: { is_host: false, can: { pause: false, resume: false, undo: false, add_time: false, start_now: false, settings: false } },
    league_started: false,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.pollLeagueDraft.mockResolvedValue({ ok: true, reason: "", state: "live", seq: 4, now: NOW, changed: false });
  apiMock.leagueDraftQueue.mockResolvedValue({ ok: true, reason: "" });
});

describe("the live draft room", () => {
  it("says it plainly when you are on the clock, shows the server clock, and labels AI GMs", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room());
    render(<SimLeagueDraft id="lg1" />);
    expect(await screen.findByText("You're on the clock")).toBeInTheDocument();
    expect(screen.getByTestId("pick-clock").textContent).toMatch(/^\d\d:\d\d$/);
    expect(screen.getByText("1 AI GM")).toBeInTheDocument();
  });

  it("names who is picking when it is not your turn, with the AI GM label", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room({ clock: { ...room().clock!, team_id: "c", pick: 3 }, you: { team_id: "b", auto: false, on_the_clock: false } }));
    render(<SimLeagueDraft id="lg1" />);
    expect(await screen.findByTestId("who-is-up")).toHaveTextContent("Empty Seat (AI GM) is picking");
    expect(screen.queryByText("You're on the clock")).toBeNull();
    expect(screen.queryByRole("button", { name: /^Draft (Casey|Drew)/ })).toBeNull();
  });

  it("only the commissioner sees the commissioner controls", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room());
    const view = render(<SimLeagueDraft id="lg1" />);
    await screen.findByText("You're on the clock");
    expect(screen.queryByTestId("draft-commissioner")).toBeNull();
    view.unmount();
    apiMock.getLeagueDraft.mockResolvedValue(room({ commissioner: { is_host: true, can: { pause: true, resume: false, undo: false, add_time: true, start_now: false, settings: false } } }));
    render(<SimLeagueDraft id="lg1" />);
    const box = await screen.findByTestId("draft-commissioner");
    expect(box).toHaveTextContent("Pause");
    expect(box).toHaveTextContent("Add 30 seconds");
    expect(box).toHaveTextContent("Take back last pick: Pause the draft before taking a pick back.");
  });

  it("a paused draft says so, and undo is offered to the commissioner only while paused", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room({ state: "paused", clock: { ...room().clock!, ends_at: null, paused_seconds_left: 41 }, commissioner: { is_host: true, can: { pause: false, resume: true, undo: true, add_time: true, start_now: false, settings: false } } }));
    render(<SimLeagueDraft id="lg1" />);
    expect(await screen.findByText("The draft is paused")).toBeInTheDocument();
    expect(screen.getByTestId("draft-commissioner")).toHaveTextContent("Resume");
    expect(screen.getByRole("button", { name: "Take back last pick" })).toBeEnabled();
    expect(screen.getByTestId("pick-clock")).toHaveTextContent("00:41");
  });

  it("sends one pick however many times Draft is tapped", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room());
    let finish: (v: unknown) => void = () => {};
    apiMock.leagueDraftPick.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    render(<SimLeagueDraft id="lg1" />);
    const draft = await screen.findByRole("button", { name: /Draft Runner/ });
    fireEvent.click(draft);
    fireEvent.click(draft);
    fireEvent.click(draft);
    expect(apiMock.leagueDraftPick).toHaveBeenCalledTimes(1);
    expect(apiMock.leagueDraftPick.mock.calls[0][1]).toBe("p9");
    expect(apiMock.leagueDraftPick.mock.calls[0][2]).toMatch(/^c-/);
    finish({ ok: true, reason: "", n: 2 });
    await waitFor(() => expect(screen.getByText("Drafted Casey Runner")).toBeInTheDocument());
  });

  it("a stale pick shows the server's words and reads the room again", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room());
    apiMock.leagueDraftPick.mockResolvedValue({ ok: false, reason: "player_taken", message: "That player was already drafted." });
    render(<SimLeagueDraft id="lg1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Draft Runner/ }));
    expect(await screen.findByText("That player was already drafted.")).toBeInTheDocument();
    await waitFor(() => expect(apiMock.getLeagueDraft.mock.calls.length).toBeGreaterThan(1));
  });

  it("a pick that did not get through says so and can be tried again with the same command id", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room());
    apiMock.leagueDraftPick.mockRejectedValueOnce(Object.assign(new Error("Network request failed"), { status: 0 })).mockResolvedValueOnce({ ok: true, reason: "", duplicate: true });
    render(<SimLeagueDraft id="lg1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Draft Runner/ }));
    expect(await screen.findByTestId("pick-unsent")).toHaveTextContent("Your pick was not sent");
    fireEvent.click(screen.getByRole("button", { name: /Try again: Casey Runner/ }));
    await waitFor(() => expect(apiMock.leagueDraftPick).toHaveBeenCalledTimes(2));
    expect(apiMock.leagueDraftPick.mock.calls[1][2]).toBe(apiMock.leagueDraftPick.mock.calls[0][2]);
  });

  it("before the draft it counts down to the start, shows the order and who is here", async () => {
    apiMock.getLeagueDraft.mockResolvedValue(room({ state: "scheduled", clock: null, picks: [], picks_made: 0, draft: { ...room().draft, start_at: new Date(Date.now() + 3 * 3600_000).toISOString() }, you: { team_id: "b", auto: false } }));
    render(<SimLeagueDraft id="lg1" />);
    expect(await screen.findByRole("heading", { name: /Draft starts in [23] hr/ })).toBeInTheDocument();
    expect(screen.getByText("Saturday, Aug 28 at 8:00 PM ET")).toBeInTheDocument();
    const order = screen.getByTestId("draft-order");
    expect(order).toHaveTextContent("2. Night Owls (you)");
    expect(order).toHaveTextContent("AI GM");
  });

  it("after the last pick it shows the recap and opens the league", async () => {
    const picks: RoomPick[] = [
      { n: 1, round: 1, pick_in_round: 1, team_id: "a", player: player("p1", "Jordan Vale"), auto: false, value_over_adp: 2 },
      { n: 2, round: 1, pick_in_round: 2, team_id: "b", player: player("p2", "Sam Receiver", "WR"), auto: false, value_over_adp: 5 },
      { n: 3, round: 1, pick_in_round: 3, team_id: "c", player: player("p3", "Lee Back"), auto: true, value_over_adp: -1 },
    ];
    apiMock.getLeagueDraft.mockResolvedValue(room({ state: "complete", clock: null, picks, picks_made: 3, picks_total: 3, league_started: true }));
    render(<SimLeagueDraft id="lg1" />);
    expect(await screen.findByTestId("draft-recap")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open your league" }));
    expect(push).toHaveBeenCalledWith("/sim-leagues/lg1");
  });

  it("a league with no live draft says so", async () => {
    apiMock.getLeagueDraft.mockResolvedValue({ ok: false, reason: "draft_not_available", message: "This league does not have a live draft." });
    render(<SimLeagueDraft id="lg1" />);
    expect(await screen.findByText("This league does not have a live draft.")).toBeInTheDocument();
  });
});
