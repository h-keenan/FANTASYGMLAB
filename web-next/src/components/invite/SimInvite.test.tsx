import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));
const gate = vi.hoisted(() => ({ run: vi.fn(async (action: () => unknown): Promise<{ ran: boolean; value?: unknown }> => ({ ran: true, value: await action() })) }));
vi.mock("@/context/UsernameGateContext", () => ({ useRequireUsername: () => gate.run }));
vi.mock("@/components/SignInForm", () => ({ SignInForm: () => <div data-testid="sign-in-form" /> }));
const remember = vi.hoisted(() => vi.fn());
vi.mock("@/lib/landingEntry", () => ({ rememberReturnPath: remember, LANDING_SIGNIN_PATH: "/#sign-in" }));
const mocks = vi.hoisted(() => ({ previewSimInvite: vi.fn(), getMyUsername: vi.fn(), joinSimLobby: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { JoinAfterAccount } from "./JoinAfterAccount";
import { SimInviteSignedOut } from "./SimInvite";
import { joinIntentFor, rememberJoinIntent } from "@/lib/simJoinIntent";
import type { SimInvite } from "@/lib/simInvite";

const invite = (over: Partial<SimInvite> = {}): SimInvite => ({
  status: "open", league_name: "Sunday Crew", host_team: "Harbor Foxes", teams: 10, seats_filled: 2,
  seats: [{ team_name: "Harbor Foxes" }, { team_name: "Pine Wolves" }], starts_text: "Starts when the commissioner starts it",
  week_hours: 48, week_text: "A new week every 2 days", season_text: "Full season with playoffs", ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe("the signed-out invite page", () => {
  it("shows a skeleton first, then the league, the seats and what FantasyDesk is", async () => {
    mocks.previewSimInvite.mockResolvedValue({ ok: true, reason: "", invite: invite() });
    render(<SimInviteSignedOut code="ABC234" />);
    expect(screen.getByRole("status", { name: /loading league invite/i })).toBeInTheDocument();
    expect(screen.queryByText(/sign in to join a league/i)).toBeNull();
    expect(await screen.findByTestId("invite-title")).toHaveTextContent("Sunday Crew");
    expect(screen.getByText("Harbor Foxes saved you a seat in their league.")).toBeInTheDocument();
    expect(screen.getByText("2 of 10")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").filter((li) => li.getAttribute("aria-label") === "Open seat")).toHaveLength(8);
    expect(screen.getByRole("button", { name: "Create free account and join" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "I already have an account" })).toBeInTheDocument();
    expect(screen.getByText("Free to join. No card needed.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What is FantasyDesk?" })).toBeInTheDocument();
    expect(screen.getByText(/Sleeper and ESPN leagues/)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(4);
  });

  it("either button opens the account step, remembers the ask and the page to come back to", async () => {
    mocks.previewSimInvite.mockResolvedValue({ ok: true, reason: "", invite: invite() });
    render(<SimInviteSignedOut code="ABC234" />);
    fireEvent.click(await screen.findByRole("button", { name: "I already have an account" }));
    expect(screen.getByTestId("sign-in-form")).toBeInTheDocument();
    expect(remember).toHaveBeenCalledWith("/join/ABC234");
    expect(joinIntentFor("ABC234")).toBe(true);
  });

  it("a full league keeps the card words, offers no join and asks nothing to be remembered", async () => {
    mocks.previewSimInvite.mockResolvedValue({ ok: true, reason: "", invite: invite({ status: "full", seats_filled: 10 }) });
    render(<SimInviteSignedOut code="ABC234" />);
    expect(await screen.findByText("Sunday Crew is full")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /and join/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create free account" }));
    expect(joinIntentFor("ABC234")).toBe(false);
    expect(screen.getByRole("heading", { name: "What is FantasyDesk?" })).toBeInTheDocument();
  });

  it.each([
    [{ ok: true, reason: "", invite: invite({ status: "started" }) }, "Sunday Crew has already started"],
    [{ ok: false, reason: "lobby_not_found", invite: { status: "not_found" } }, "We can't find that league"],
    [{ ok: false, reason: "unavailable" }, "Fantasy Sim leagues are not open right now"],
  ])("states without a seat still say what FantasyDesk is (%#)", async (answer, title) => {
    mocks.previewSimInvite.mockResolvedValue(answer);
    render(<SimInviteSignedOut code="ABC234" />);
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What is FantasyDesk?" })).toBeInTheDocument();
  });

  it("offline shows Try again and a second look recovers", async () => {
    mocks.previewSimInvite.mockResolvedValueOnce({ ok: false, reason: "network" }).mockResolvedValue({ ok: true, reason: "", invite: invite() });
    render(<SimInviteSignedOut code="ABC234" />);
    expect(await screen.findByText("We could not reach FantasyDesk")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "What is FantasyDesk?" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("invite-title")).toHaveTextContent("Sunday Crew");
  });
});

describe("after the account", () => {
  it("joins once when they asked to, with a team named after their username", async () => {
    rememberJoinIntent("ABC234");
    mocks.getMyUsername.mockResolvedValue({ ok: true, username: "maple" });
    mocks.joinSimLobby.mockResolvedValue({ ok: true, reason: "" });
    const { rerender } = render(<JoinAfterAccount code="ABC234"><p>the lobby</p></JoinAfterAccount>);
    expect(await screen.findByText("the lobby")).toBeInTheDocument();
    expect(mocks.joinSimLobby).toHaveBeenCalledTimes(1);
    expect(mocks.joinSimLobby).toHaveBeenCalledWith("ABC234", "maple's Team");
    expect(joinIntentFor("ABC234")).toBe(false);
    rerender(<JoinAfterAccount code="ABC234"><p>the lobby</p></JoinAfterAccount>);
    await act(async () => undefined);
    expect(mocks.joinSimLobby).toHaveBeenCalledTimes(1);
  });

  it("never joins a signed-in person who only opened the link", async () => {
    render(<JoinAfterAccount code="ABC234"><p>the lobby</p></JoinAfterAccount>);
    expect(await screen.findByText("the lobby")).toBeInTheDocument();
    expect(mocks.joinSimLobby).not.toHaveBeenCalled();
  });

  it("a failed join ends on the lobby with the reason and the ask forgotten", async () => {
    rememberJoinIntent("ABC234");
    mocks.getMyUsername.mockResolvedValue(null);
    mocks.joinSimLobby.mockResolvedValue({ ok: false, reason: "lobby_full" });
    render(<JoinAfterAccount code="ABC234"><p>the lobby</p></JoinAfterAccount>);
    expect(await screen.findByText("the lobby")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/could not save your seat/i));
    expect(mocks.joinSimLobby).toHaveBeenCalledWith("ABC234", "");
    expect(joinIntentFor("ABC234")).toBe(false);
  });

  it("closing the username step cancels quietly and leaves the lobby's own Join button", async () => {
    rememberJoinIntent("ABC234");
    gate.run.mockResolvedValueOnce({ ran: false });
    render(<JoinAfterAccount code="ABC234"><p>the lobby</p></JoinAfterAccount>);
    expect(await screen.findByText("the lobby")).toBeInTheDocument();
    expect(mocks.joinSimLobby).not.toHaveBeenCalled();
  });
});
