import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace, back: vi.fn() }), useParams: () => ({}), usePathname: () => "/learn/week", useSearchParams: () => new URLSearchParams() }));
const guest = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
const auth = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: auth.session, signInAsGuest: guest, loading: false }) }));
const gate = vi.hoisted(() => ({ run: vi.fn(async (action: () => unknown): Promise<{ ran: boolean; value?: unknown }> => ({ ran: true, value: await action() })) }));
vi.mock("@/context/UsernameGateContext", () => ({ useRequireUsername: () => gate.run }));
const mocks = vi.hoisted(() => ({
  postAgeCheck: vi.fn(),
  previewFriendLeague: vi.fn(),
  joinFriendLeague: vi.fn(),
  getLearnProgress: vi.fn(),
  putLearnProgress: vi.fn(),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { FriendInvite } from "./FriendInvite";
import { LessonView } from "./LessonView";
import type { FriendLeague } from "@/lib/friendLeagues";

const league = (over: Partial<FriendLeague> = {}): FriendLeague => ({
  code: "K7M2QX", name: "Sunday Regulars", sport: "football", season: 2027, rules: "simple", teams: 8, seats_filled: 2, seats_open: 6, ai_seats: 6,
  is_commissioner: false, your_seat: 2, practice: { done: false, game_id: null },
  members: [
    { seat: 1, is_you: false, is_commissioner: true, blocked: false, team_name: "Alex", practice_done: false },
    { seat: 2, is_you: true, is_commissioner: false, blocked: false, team_name: "Maya", practice_done: false },
  ], ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  auth.session = { user: { id: "u" } };
  mocks.getLearnProgress.mockResolvedValue({ ok: true, reason: "", done: ["lineup"] });
  mocks.putLearnProgress.mockResolvedValue({ ok: true, reason: "" });
});

describe("the invite link", () => {
  it("falls back to the ordinary lobby page when the code is not a friends league", async () => {
    mocks.previewFriendLeague.mockResolvedValue({ ok: false, reason: "friend_leagues_unavailable" });
    render(<FriendInvite code="ABC123" fallback={<p>ordinary sim lobby</p>} />);
    expect(await screen.findByText("ordinary sim lobby")).toBeInTheDocument();
    mocks.previewFriendLeague.mockResolvedValue({ ok: false, reason: "league_not_found" });
    render(<FriendInvite code="ZZZ999" fallback={<p>second lobby</p>} />);
    expect(await screen.findByText("second lobby")).toBeInTheDocument();
  });

  it("shows Try again on a lost connection, never the ordinary lobby, and recovers on retry", async () => {
    mocks.previewFriendLeague.mockResolvedValueOnce({ ok: false, reason: "network" });
    mocks.previewFriendLeague.mockResolvedValueOnce({ ok: true, reason: "", league_name: "Sunday Regulars", host_first_name: "Alex", seats_filled: 3, seats_total: 8 });
    render(<FriendInvite code="NET123" fallback={<p>ordinary sim lobby</p>} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(screen.queryByText("ordinary sim lobby")).toBeNull();
    expect(await screen.findByText("Alex invited you to Sunday Regulars")).toBeInTheDocument();
  });

  it("treats a rejected preview call like a lost connection", async () => {
    mocks.previewFriendLeague.mockRejectedValueOnce(new Error("boom"));
    render(<FriendInvite code="NET124" fallback={<p>ordinary sim lobby</p>} />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.queryByText("ordinary sim lobby")).toBeNull();
  });

  it("shows the logged-out preview with only the four facts, and joins through the one gate, never through a throwaway guest session", async () => {
    auth.session = null;
    mocks.previewFriendLeague.mockResolvedValue({ ok: true, reason: "", league_name: "Sunday Regulars", host_first_name: "Alex", seats_filled: 3, seats_total: 8 });
    mocks.joinFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league() });
    render(<FriendInvite code="K7M2QX" fallback={<p>ordinary sim lobby</p>} />);
    expect(await screen.findByText("Alex invited you to Sunday Regulars")).toBeInTheDocument();
    expect(screen.getByText(/Alex and 2 friends are in\. 5 spots left/)).toBeInTheDocument();
    expect(screen.getByText(/Real players, made up scores/)).toBeInTheDocument();
    expect(screen.getByText(/No money and no prizes\. Just the game/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/name your team/i), { target: { value: "Waffle Kings" } });
    fireEvent.click(screen.getByRole("button", { name: /join sunday regulars/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/friends/K7M2QX"));
    expect(gate.run).toHaveBeenCalledTimes(1);
    expect(guest).not.toHaveBeenCalled();
    expect(mocks.joinFriendLeague.mock.calls[0][1]).toMatchObject({ team_name: "Waffle Kings" });
  });

  it("a signed-out friend goes through the gate (account, then username) once, and only then joins", async () => {
    auth.session = null;
    const order: string[] = [];
    gate.run.mockImplementationOnce(async (action: () => unknown) => (order.push("gate"), { ran: true, value: await action() }));
    mocks.previewFriendLeague.mockResolvedValue({ ok: true, reason: "", league_name: "Sunday Regulars", host_first_name: "Alex", seats_filled: 3, seats_total: 8 });
    mocks.joinFriendLeague.mockImplementationOnce(async () => (order.push("join"), { ok: true, reason: "", league: league() }));
    render(<FriendInvite code="K7M2QX" fallback={null} />);
    fireEvent.click(await screen.findByRole("button", { name: /join sunday regulars/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/friends/K7M2QX"));
    expect(order).toEqual(["gate", "join"]);
    expect(gate.run).toHaveBeenCalledTimes(1);
  });

  it("closing the username step cancels the join and gives the button back", async () => {
    mocks.previewFriendLeague.mockResolvedValue({ ok: true, reason: "", league_name: "Sunday Regulars", host_first_name: "Alex", seats_filled: 3, seats_total: 8 });
    gate.run.mockImplementationOnce(async () => ({ ran: false }));
    render(<FriendInvite code="K7M2QX" fallback={null} />);
    fireEvent.click(await screen.findByRole("button", { name: /join sunday regulars/i }));
    await waitFor(() => expect(gate.run).toHaveBeenCalledTimes(1));
    expect(mocks.joinFriendLeague).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole("button", { name: /join sunday regulars/i })).not.toBeDisabled());
  });

  it("asks for the birthday when the server needs it, then retries the join", async () => {
    mocks.previewFriendLeague.mockResolvedValue({ ok: true, reason: "", league_name: "Sunday Regulars", host_first_name: "Alex", seats_filled: 1, seats_total: 8 });
    mocks.joinFriendLeague.mockResolvedValueOnce({ ok: false, reason: "age_check_required" }).mockResolvedValueOnce({ ok: true, reason: "", league: league() });
    mocks.postAgeCheck.mockResolvedValue({ ok: true, reason: "", age: "13_plus" });
    render(<FriendInvite code="K7M2QX" fallback={null} />);
    fireEvent.click(await screen.findByRole("button", { name: /join sunday regulars/i }));
    fireEvent.change(await screen.findByLabelText(/birth month/i), { target: { value: "11" } });
    fireEvent.change(screen.getByLabelText(/birth year/i), { target: { value: "1988" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/friends/K7M2QX"));
    expect(mocks.joinFriendLeague).toHaveBeenCalledTimes(2);
  });

  it("says so at once when the server asks for the birthday again after it was passed, instead of looping", async () => {
    mocks.previewFriendLeague.mockResolvedValue({ ok: true, reason: "", league_name: "Sunday Regulars", host_first_name: "Alex", seats_filled: 1, seats_total: 8 });
    mocks.joinFriendLeague.mockResolvedValue({ ok: false, reason: "age_check_required" });
    mocks.postAgeCheck.mockResolvedValue({ ok: true, reason: "", age: "13_plus" });
    render(<FriendInvite code="K7M2QX" fallback={null} />);
    fireEvent.click(await screen.findByRole("button", { name: /join sunday regulars/i }));
    fireEvent.change(await screen.findByLabelText(/birth month/i), { target: { value: "11" } });
    fireEvent.change(screen.getByLabelText(/birth year/i), { target: { value: "1988" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByText(/could not confirm your age check/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/birth month/i)).toBeNull();
  });
});

describe("lessons", () => {
  it("answers the points question and records progress once", async () => {
    render(<LessonView lessonKey="points" leagueCode="K7M2QX" />);
    expect(screen.getByText("Lesson 2 of 5")).toBeInTheDocument();
    expect(screen.getAllByText("Example").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "14" }));
    expect(await screen.findByText(/Not quite/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "20" }));
    expect(await screen.findByText(/Yes\. 8 points for the yards/)).toBeInTheDocument();
    expect(mocks.putLearnProgress).toHaveBeenCalledTimes(1);
    expect(mocks.putLearnProgress).toHaveBeenCalledWith("points");
    fireEvent.click(screen.getByRole("button", { name: "Next lesson" }));
    expect(push).toHaveBeenCalledWith("/learn/waivers?league=K7M2QX");
  });

  it("the last lesson finishes back at the league (no page before it: the league's own page)", () => {
    render(<LessonView lessonKey="week" leagueCode="K7M2QX" />);
    fireEvent.click(screen.getByRole("button", { name: "Finish lessons" }));
    expect(push).toHaveBeenCalledWith("/sim-lobby/K7M2QX");
  });

  it("says so when the answer could not be saved, and the lesson still works", async () => {
    mocks.putLearnProgress.mockRejectedValueOnce(new Error("offline"));
    render(<LessonView lessonKey="points" leagueCode="K7M2QX" />);
    fireEvent.click(screen.getByRole("button", { name: "20" }));
    expect(await screen.findByText(/Your progress did not save/)).toBeInTheDocument();
    expect(screen.getByText(/Yes\. 8 points for the yards/)).toBeInTheDocument();
  });

  it("the last lesson opened directly (nothing to go back to) goes to the leagues list, not out of the site", () => {
    render(<LessonView lessonKey="week" />);
    fireEvent.click(screen.getByRole("button", { name: "Finish lessons" }));
    expect(push).toHaveBeenCalledWith("/leagues");
  });

  it("an unknown lesson is a plain not found", () => {
    render(<LessonView lessonKey="nope" />);
    expect(screen.getByText("Lesson not found")).toBeInTheDocument();
  });
});
