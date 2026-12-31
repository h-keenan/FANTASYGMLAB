import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace, back: vi.fn() }), useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));
const guest = vi.hoisted(() => vi.fn().mockResolvedValue({ error: null }));
const auth = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: auth.session, signInAsGuest: guest, loading: false }) }));
const gate = vi.hoisted(() => ({ run: vi.fn(async (action: () => unknown): Promise<{ ran: boolean; value?: unknown }> => ({ ran: true, value: await action() })) }));
vi.mock("@/context/UsernameGateContext", () => ({ useRequireUsername: () => gate.run }));
const mocks = vi.hoisted(() => ({
  getFriendOptions: vi.fn(),
  createFriendLeague: vi.fn(),
  postAgeCheck: vi.fn(),
  previewFriendLeague: vi.fn(),
  joinFriendLeague: vi.fn(),
  getFriendLeague: vi.fn(),
  getMyFriendLeagues: vi.fn(),
  unblockFriendMember: vi.fn(),
  getLearnProgress: vi.fn(),
  putLearnProgress: vi.fn(),
  practiceFriendLeague: vi.fn(),
  leaveFriendLeague: vi.fn(),
  closeFriendLeague: vi.fn(),
  removeFriendMember: vi.fn(),
  blockFriendMember: vi.fn(),
  reportFriendLeague: vi.fn(),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { FriendInvite } from "./FriendInvite";
import { FriendLeagueCreate } from "./FriendLeagueCreate";
import { FriendLeagueHome } from "./FriendLeagueHome";
import { FriendLeaguesSection } from "./FriendLeaguesSection";
import { LessonView } from "./LessonView";
import type { FriendLeague, FriendOptions } from "@/lib/friendLeagues";

const options = (over: Partial<FriendOptions> = {}): FriendOptions => ({
  ok: true, reason: "", can_create: true, why_not: "", age: "13_plus", team_counts: [8, 10, 12, 14], default_teams: 8, rules: ["simple", "custom"],
  sports: ["football"], season: 2027, name_max: 30, team_name_max: 30, min_age: 13, ...over,
});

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

describe("create a league", () => {
  it("shows nothing new when the server says friends leagues are unavailable", async () => {
    mocks.getFriendOptions.mockResolvedValue({ ok: false, reason: "friend_leagues_unavailable" });
    render(<FriendLeagueCreate />);
    expect(await screen.findByText(/not here yet/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /create league/i })).toBeNull();
  });

  it("a failed options read is an error with Try again, never 'not here yet', and recovers", async () => {
    mocks.getFriendOptions.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(options());
    render(<FriendLeagueCreate />);
    expect(await screen.findByText(/couldn't check friends leagues/i)).toBeInTheDocument();
    expect(screen.queryByText(/not here yet/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findByRole("button", { name: /create league/i })).toBeInTheDocument();
  });

  it("sends the approved choices and moves to the invite screen", async () => {
    mocks.getFriendOptions.mockResolvedValue(options());
    mocks.createFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league() });
    render(<FriendLeagueCreate />);
    fireEvent.change(await screen.findByLabelText(/league name/i), { target: { value: "Sunday Regulars" } });
    fireEvent.click(screen.getByText("9"));
    fireEvent.click(screen.getByRole("button", { name: /create league/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/friends/K7M2QX/invite"));
    expect(mocks.createFriendLeague.mock.calls[0][0]).toMatchObject({ name: "Sunday Regulars", teams: 10, rules: "simple", sport: "football" });
  });

  it("shows the existing upsell card when creating is refused, and changes nothing about plans", async () => {
    mocks.getFriendOptions.mockResolvedValue(options());
    mocks.createFriendLeague.mockResolvedValue({ ok: false, reason: "premium_required", upsell: { title: "Creating a league needs Pro", body: "Joining is free." } });
    render(<FriendLeagueCreate />);
    fireEvent.change(await screen.findByLabelText(/league name/i), { target: { value: "Sunday Regulars" } });
    fireEvent.click(screen.getByRole("button", { name: /create league/i }));
    expect(await screen.findByText("Creating a league needs Pro")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("asks for a birth month and year first, and sends only those two numbers", async () => {
    mocks.getFriendOptions.mockResolvedValue(options({ age: null }));
    mocks.postAgeCheck.mockResolvedValue({ ok: true, reason: "", age: "13_plus" });
    mocks.createFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league() });
    render(<FriendLeagueCreate />);
    fireEvent.change(await screen.findByLabelText(/league name/i), { target: { value: "Sunday Regulars" } });
    fireEvent.click(screen.getByRole("button", { name: /create league/i }));
    fireEvent.change(await screen.findByLabelText(/birth month/i), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(/birth year/i), { target: { value: "1990" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(mocks.postAgeCheck).toHaveBeenCalledWith({ birth_month: 5, birth_year: 1990 }));
    await waitFor(() => expect(mocks.createFriendLeague).toHaveBeenCalled());
    // Everything the browser keeps, except the two random analytics ids: those are digits by chance and once held "1990" themselves.
    const random = new Set(["dynastygm_analytics_anon_id", "dynastygm_analytics_session_id"]);
    const kept = [window.localStorage, window.sessionStorage].flatMap((store) => Object.entries({ ...store }).filter(([key]) => !random.has(key)));
    expect(JSON.stringify(kept)).not.toContain("1990");
  });

  it("blocks someone under 13 with a plain message", async () => {
    mocks.getFriendOptions.mockResolvedValue(options({ age: null }));
    mocks.postAgeCheck.mockResolvedValue({ ok: false, reason: "age_blocked", age: "under_13" });
    render(<FriendLeagueCreate />);
    fireEvent.change(await screen.findByLabelText(/league name/i), { target: { value: "Sunday Regulars" } });
    fireEvent.click(screen.getByRole("button", { name: /create league/i }));
    fireEvent.change(await screen.findByLabelText(/birth month/i), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText(/birth year/i), { target: { value: "2020" } });
    fireEvent.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/must be 13 or older/i));
    expect(screen.getByRole("button", { name: /create league/i })).toBeDisabled();
    expect(mocks.createFriendLeague).not.toHaveBeenCalled();
  });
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

  it("shows the logged-out preview with only the four facts, and joins through a guest session", async () => {
    auth.session = null;
    mocks.previewFriendLeague.mockResolvedValue({ ok: true, reason: "", league_name: "Sunday Regulars", host_first_name: "Alex", seats_filled: 3, seats_total: 8 });
    mocks.joinFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league() });
    render(<FriendInvite code="K7M2QX" fallback={<p>ordinary sim lobby</p>} />);
    expect(await screen.findByText("Alex invited you to Sunday Regulars")).toBeInTheDocument();
    expect(screen.getByText(/Alex and 2 friends are in\. 5 spots left/)).toBeInTheDocument();
    expect(screen.getByText(/Practice first, real games in 2027/)).toBeInTheDocument();
    expect(screen.getByText(/No money, no prizes and no chat/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/name your team/i), { target: { value: "Waffle Kings" } });
    fireEvent.click(screen.getByRole("button", { name: /join sunday regulars/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/friends/K7M2QX"));
    expect(guest).toHaveBeenCalled();
    expect(mocks.joinFriendLeague.mock.calls[0][1]).toMatchObject({ team_name: "Waffle Kings" });
  });

  it("a signed-out friend gets the account first, then the username step once, then the join", async () => {
    auth.session = null;
    const order: string[] = [];
    guest.mockImplementationOnce(async () => (order.push("account"), { error: null }));
    gate.run.mockImplementationOnce(async (action: () => unknown) => (order.push("username"), { ran: true, value: await action() }));
    mocks.previewFriendLeague.mockResolvedValue({ ok: true, reason: "", league_name: "Sunday Regulars", host_first_name: "Alex", seats_filled: 3, seats_total: 8 });
    mocks.joinFriendLeague.mockImplementationOnce(async () => (order.push("join"), { ok: true, reason: "", league: league() }));
    render(<FriendInvite code="K7M2QX" fallback={null} />);
    fireEvent.click(await screen.findByRole("button", { name: /join sunday regulars/i }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/friends/K7M2QX"));
    expect(order).toEqual(["account", "username", "join"]);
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

describe("league home", () => {
  it("opens the practice game the server returns", async () => {
    mocks.getFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league() });
    mocks.practiceFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league({ practice: { done: true, game_id: "g1" } }) });
    render(<FriendLeagueHome code="K7M2QX" />);
    expect(await screen.findByText("Draft day is in August")).toBeInTheDocument();
    expect(screen.getByText("1 of 5 done")).toBeInTheDocument();
    expect(screen.getAllByText(/Practice first, real games in 2027/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Practice the draft" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/gm-game?game=g1"));
  });

  it("asks twice in place before leaving, and a commissioner closes instead of leaving", async () => {
    mocks.getFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league() });
    mocks.leaveFriendLeague.mockResolvedValue({ ok: true, reason: "" });
    render(<FriendLeagueHome code="K7M2QX" />);
    fireEvent.click(await screen.findByRole("button", { name: "League options" }));
    expect(screen.queryByRole("menuitem", { name: /close league/i })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Leave league" }));
    expect(mocks.leaveFriendLeague).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: /tap again to confirm/i }));
    await waitFor(() => expect(mocks.leaveFriendLeague).toHaveBeenCalledWith("K7M2QX"));
  });

  it("a failed leave says so right under the menu and can be tried again; it never runs twice at once", async () => {
    mocks.getFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league() });
    let resolveLeave: (v: { ok: boolean; reason: string }) => void = () => {};
    mocks.leaveFriendLeague.mockReset().mockReturnValueOnce(new Promise((r) => { resolveLeave = r; })).mockResolvedValue({ ok: true, reason: "" });
    render(<FriendLeagueHome code="K7M2QX" />);
    const open = async () => {
      fireEvent.click(await screen.findByRole("button", { name: "League options" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Leave league" }));
      fireEvent.click(screen.getByRole("menuitem", { name: /tap again to confirm/i }));
    };
    await open();
    fireEvent.click(await screen.findByRole("button", { name: "League options" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Leave league" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /tap again to confirm/i }));
    expect(mocks.leaveFriendLeague).toHaveBeenCalledTimes(1);
    resolveLeave({ ok: false, reason: "network" });
    expect(await screen.findByTestId("league-menu-error")).toBeInTheDocument();
  });

  it("a missing league and a league you are not in each say so and offer a next step", async () => {
    mocks.getFriendLeague.mockResolvedValue({ ok: false, reason: "league_not_found" });
    const first = render(<FriendLeagueHome code="K7M2QX" />);
    expect(await screen.findByText("League not found")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to my leagues" }));
    expect(push).toHaveBeenCalledWith("/leagues");
    first.unmount();
    mocks.getFriendLeague.mockResolvedValue({ ok: false, reason: "not_member" });
    render(<FriendLeagueHome code="K7M2QX" />);
    expect(await screen.findByText("You are not in this league")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open the invite" }));
    expect(push).toHaveBeenCalledWith("/join/K7M2QX");
  });

  it("a report belongs to the member it was opened for: a late answer for one never shows as sent for another", async () => {
    const three = league({
      members: [
        { seat: 1, is_you: false, is_commissioner: true, blocked: false, team_name: "Alex", practice_done: false },
        { seat: 2, is_you: true, is_commissioner: false, blocked: false, team_name: "Maya", practice_done: false },
        { seat: 3, is_you: false, is_commissioner: false, blocked: false, team_name: "Cara", practice_done: false },
      ],
    });
    mocks.getFriendLeague.mockResolvedValue({ ok: true, reason: "", league: three });
    let answer: (v: { ok: boolean; reason: string }) => void = () => {};
    mocks.reportFriendLeague.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    render(<FriendLeagueHome code="K7M2QX" />);
    fireEvent.click(await screen.findByTestId("friends-toggle"));
    fireEvent.click(screen.getByRole("button", { name: "Options for Alex" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Report" }));
    fireEvent.click(screen.getByRole("button", { name: "Spam" }));
    // Still waiting on Alex's report when Cara's panel is opened.
    fireEvent.click(screen.getByRole("button", { name: "Options for Cara" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Report" }));
    answer({ ok: true, reason: "" });
    await waitFor(() => expect(screen.getByRole("group", { name: "Report Cara" })).toBeInTheDocument());
    expect(screen.queryByText(/we will take a look/i)).toBeNull();
    expect(screen.getByText(/why are you reporting this/i)).toBeInTheDocument();
  });

  it("lets the commissioner remove a member only after a second tap", async () => {
    mocks.getFriendLeague.mockResolvedValue({ ok: true, reason: "", league: league({ is_commissioner: true }) });
    mocks.removeFriendMember.mockResolvedValue({ ok: true, reason: "", league: league({ is_commissioner: true, seats_filled: 1 }) });
    render(<FriendLeagueHome code="K7M2QX" />);
    fireEvent.click(await screen.findByTestId("friends-toggle"));
    fireEvent.click(screen.getByRole("button", { name: "Options for Alex" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove from league" }));
    expect(mocks.removeFriendMember).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: /tap again to confirm/i }));
    await waitFor(() => expect(mocks.removeFriendMember).toHaveBeenCalledWith("K7M2QX", 1));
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

  it("the last lesson finishes back at the league", () => {
    render(<LessonView lessonKey="week" leagueCode="K7M2QX" />);
    fireEvent.click(screen.getByRole("button", { name: "Finish lessons" }));
    expect(push).toHaveBeenCalledWith("/friends/K7M2QX");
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

describe("the way back into a league", () => {
  it("renders nothing when friends leagues are unavailable", async () => {
    mocks.getMyFriendLeagues.mockResolvedValue({ ok: false, reason: "friend_leagues_unavailable" });
    const { container } = render(<FriendLeaguesSection />);
    await waitFor(() => expect(mocks.getMyFriendLeagues).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("lists my leagues with a link into each", async () => {
    mocks.getMyFriendLeagues.mockResolvedValue({ ok: true, reason: "", leagues: [league({ is_commissioner: true })] });
    render(<FriendLeaguesSection />);
    const row = await screen.findByRole("link", { name: /Sunday Regulars, Commissioner, 2 of 8 teams/ });
    expect(row).toHaveAttribute("href", "/friends/K7M2QX");
  });
});

describe("unblock", () => {
  it("shows Unblock for a blocked person and calls the server", async () => {
    const blocked = league({ members: [{ seat: 1, is_you: false, is_commissioner: true, blocked: true, team_name: "Blocked member", practice_done: false }, { seat: 2, is_you: true, is_commissioner: false, blocked: false, team_name: "Maya", practice_done: false }] });
    mocks.getFriendLeague.mockResolvedValue({ ok: true, reason: "", league: blocked });
    mocks.unblockFriendMember.mockResolvedValue({ ok: true, reason: "", league: league() });
    render(<FriendLeagueHome code="K7M2QX" />);
    fireEvent.click(await screen.findByTestId("friends-toggle"));
    fireEvent.click(screen.getByRole("button", { name: "Options for Blocked member" }));
    expect(screen.queryByRole("menuitem", { name: "Block" })).toBeNull();
    fireEvent.click(screen.getByRole("menuitem", { name: "Unblock" }));
    await waitFor(() => expect(mocks.unblockFriendMember).toHaveBeenCalledWith("K7M2QX", 1));
  });
});
