import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  COMMISSIONER_NEXT_DUE,
  HOME_COMMISSIONER_NORMAL,
  HOME_COMMISSIONER_OPEN_SEAT,
  HOME_COMMISSIONER_PAUSE_SPENT,
  HOME_COMMISSIONER_PAUSED,
  HOME_MEMBER_PAUSED,
  HOME_NO_COMMISSIONER_BLOCK,
  LOBBY_RULES_AS_HOST,
  LOBBY_RULES_AS_MEMBER,
  LOBBY_STARTED_NO_OPEN_SEATS,
  LOBBY_STARTED_ONE_OPEN_SEAT,
  LOBBY_STARTED_OPEN_SEATS,
  LOBBY_STARTED_REMOVED,
} from "@/lib/simFriendCommissionerFixtures";
import { FRIEND_LOBBY_OPTIONS } from "@/lib/simFriendFixtures";
import { gameTimeChoices } from "@/lib/simFriendCommissioner";
import { day, freeAgents, lineup } from "@/lib/simLeagueFixtures";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  // These tests are about today's league pages: the solo screens answer "not available", so the page draws as it always did.
  getSimGame: () => Promise.resolve({ ok: true, reason: "not_available" }),
  getLeagueHome: vi.fn(),
  getLeagueLineup: vi.fn(),
  getLeagueFreeAgents: vi.fn(),
  commissionerAction: vi.fn(),
  getSimLobby: vi.fn(),
  getSimLobbyOptions: vi.fn(),
  joinSimLobby: vi.fn(),
  editSimLobbySettings: vi.fn(),
  getSimLobbyDraftQueue: vi.fn(),
  putSimLobbyDraftQueue: vi.fn(),
  getLeagueDraftOptions: vi.fn(),
  getSimPoolPlayers: vi.fn(),
  listMySimLobbies: vi.fn(),
  leaveSimLobby: vi.fn(),
  sendLeagueCommand: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLeagueCommissioner } from "./SimCommissioner";
import { SimLeagueLineup } from "./SimLeagueLineup";
import { SimLeagueDetail } from "./SimLeaguesContent";
import { SimLobbyDetail } from "./SimLobbyContent";

const ID = HOME_COMMISSIONER_NORMAL.league.id;
const ok = (extra: object = {}) => ({ ok: true, reason: "", ...extra });
const refuse = (reason: string, message?: string) => ({ ok: false, reason, ...(message ? { message } : {}) });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  apiMock.getSimPoolPlayers.mockResolvedValue({ ok: true, reason: "", players: [], total: 0, page: 1, page_size: 20 });
  apiMock.getSimLobbyDraftQueue.mockResolvedValue({ ok: true, reason: "", pids: [], locked: false });
  apiMock.getLeagueDraftOptions.mockResolvedValue({ ok: true, reason: "", types: [{ id: "live", text: "l" }, { id: "auto", text: "a" }], default_type: "live", whens: [{ id: "manual", text: "m" }, { id: "set", text: "s" }], default_when: "manual", seconds: [{ id: 60, text: "60" }, { id: 90, text: "90" }], default_seconds: 90 });
});

async function open(home: object = HOME_COMMISSIONER_NORMAL) {
  apiMock.getLeagueHome.mockResolvedValue(home);
  render(<SimLeagueCommissioner id={ID} />);
  return screen.findByTestId("commissioner-rows");
}

const row = (k: string) => screen.getByTestId(`commissioner-row-${k}`);
const dialog = () => screen.getByRole("dialog");

describe("the entry on the league home", () => {
  it("shows Commissioner tools to the commissioner only, as a link to the page", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_COMMISSIONER_NORMAL);
    render(<SimLeagueDetail id={ID} />);
    const entry = await screen.findByTestId("commissioner-entry");
    expect(entry).toHaveAttribute("href", `/sim-leagues/${ID}/commissioner`);
    expect(entry).toHaveTextContent("Commissioner tools");
  });

  it("draws nothing for a member, or when the server flag is off (no block)", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_MEMBER_PAUSED);
    const first = render(<SimLeagueDetail id={ID} />);
    await screen.findByTestId("tonight-card");
    expect(screen.queryByTestId("commissioner-entry")).toBeNull();
    first.unmount();
    apiMock.getLeagueHome.mockResolvedValue(HOME_NO_COMMISSIONER_BLOCK);
    render(<SimLeagueDetail id={ID} />);
    await screen.findByTestId("tonight-card");
    expect(screen.queryByTestId("commissioner-entry")).toBeNull();
    expect(screen.queryByTestId("friend-paused")).toBeNull();
  });
});

describe("a paused league, for everyone", () => {
  it("tells a member it is paused and when it starts again, with no empty game time tag", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_MEMBER_PAUSED);
    render(<SimLeagueDetail id={ID} />);
    const banner = await screen.findByTestId("friend-paused");
    expect(banner).toHaveTextContent("The league is paused. Games start again by");
    expect(banner).toHaveTextContent("You can still set your lineup and make claims.");
    expect((await screen.findByTestId("tonight-card")).textContent).not.toMatch(/Game time/);
  });

  it("shows the same banner on the lineup page, which copes with no game time", async () => {
    const d = day();
    apiMock.getLeagueHome.mockResolvedValue({ ...d, friend: HOME_MEMBER_PAUSED.friend, league: { ...d.league, paused: true, next_due_at: null, commands_close_at: null } });
    apiMock.getLeagueLineup.mockResolvedValue(lineup());
    render(<SimLeagueLineup id={ID} />);
    expect(await screen.findByTestId("friend-paused")).toHaveTextContent("The league is paused.");
    expect(screen.getByText("Quinn Parker")).toBeInTheDocument();
    expect(screen.queryByText(/Moves are closed/)).toBeNull();
  });
});

describe("the commissioner page", () => {
  it("shows five compact rows with their values and one row per team", async () => {
    await open();
    const rows = screen.getByTestId("commissioner-rows");
    expect(within(rows).getAllByRole("button")).toHaveLength(5);
    expect(row("rename")).toHaveTextContent("Sunday Scaries");
    expect(row("week_length")).toHaveTextContent("48 hours (Standard)");
    expect(row("extend")).toHaveTextContent("Next game:");
    expect(row("pause")).toHaveTextContent("14 of 14 pause days left this season");
    const teams = screen.getByTestId("commissioner-teams");
    expect(within(teams).getByText("Sunday Crew")).toBeInTheDocument();
    expect(within(teams).getByText("Waiver Wolves")).toBeInTheDocument();
    expect(screen.getByTestId("commissioner-not-available")).toHaveTextContent("Not available yet: trade approval and waiver rules.");
    expect(document.body.textContent).not.toMatch(/—/);
  });

  it("says only the commissioner can use it, to a member, and says nothing is there when the flag is off", async () => {
    apiMock.getLeagueHome.mockResolvedValue(HOME_MEMBER_PAUSED);
    const first = render(<SimLeagueCommissioner id={ID} />);
    expect(await screen.findByText("Only the commissioner can use these")).toBeInTheDocument();
    first.unmount();
    apiMock.getLeagueHome.mockResolvedValue(HOME_NO_COMMISSIONER_BLOCK);
    render(<SimLeagueCommissioner id={ID} />);
    expect(await screen.findByText("Commissioner tools are not available")).toBeInTheDocument();
  });

  it("a stranger gets the same not found, and a failed read says Try again", async () => {
    apiMock.getLeagueHome.mockResolvedValue({ ok: false, reason: "league_not_found" });
    const first = render(<SimLeagueCommissioner id={ID} />);
    expect(await screen.findByText("We could not find that league.")).toBeInTheDocument();
    first.unmount();
    apiMock.getLeagueHome.mockRejectedValue(new Error("offline"));
    render(<SimLeagueCommissioner id={ID} />);
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("a paused league keeps its rows, says why the clock tools wait, and offers Resume", async () => {
    await open(HOME_COMMISSIONER_PAUSED);
    expect(within(screen.getByTestId("commissioner-rows")).getAllByRole("button")).toHaveLength(2);
    expect(within(screen.getByTestId("commissioner-rows")).getAllByRole("button")[0]).toHaveTextContent("Resume the league");
    expect(screen.queryByText(/Resume it first/)).toBeNull(); // said once, on the row that fixes it
    expect(row("extend")).toHaveTextContent("No game time while paused");
    expect(row("pause")).toHaveTextContent(/Paused\. Starts again by .*Resume to change the clock\./);
    fireEvent.click(row("pause"));
    expect(dialog()).toHaveTextContent("Resuming now restarts the clock with the time that was left");
    apiMock.commissionerAction.mockResolvedValue(ok({ changed: true, paused: false, next_due_at: COMMISSIONER_NEXT_DUE }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Resume the league" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("The league is running again.");
    expect(apiMock.commissionerAction).toHaveBeenCalledWith(ID, "resume", undefined);
  });

  it("a spent pause budget shows the server's sentence and no button", async () => {
    await open(HOME_COMMISSIONER_PAUSE_SPENT);
    expect(row("pause")).toHaveTextContent("This league has used all of its pause time for the season.");
    expect(within(screen.getByTestId("commissioner-rows")).queryByRole("button", { name: /Pause/ })).toBeNull();
  });
});

describe("the clock", () => {
  it("changes the week length, then shows the server's note and the new next game", async () => {
    await open();
    fireEvent.click(row("week_length"));
    expect(within(dialog()).getByRole("button", { name: "Save week length" })).toBeDisabled();
    fireEvent.click(within(dialog()).getByRole("tab", { name: "72h Slow" }));
    apiMock.commissionerAction.mockResolvedValue(ok({ changed: true, week_hours: 72, next_due_at: COMMISSIONER_NEXT_DUE, moved: true, note: "It starts with the game after the next one." }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save week length" }));
    const done = await screen.findByTestId("commissioner-done");
    expect(done).toHaveTextContent("Weeks now take 72 hours.");
    expect(done).toHaveTextContent("It starts with the game after the next one.");
    expect(done).toHaveTextContent("Next game:");
    expect(apiMock.commissionerAction).toHaveBeenCalledWith(ID, "week-length", { week_hours: 72 });
    await waitFor(() => expect(apiMock.getLeagueHome.mock.calls.length).toBeGreaterThan(1));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("changes the game time in the person's own time and sends the UTC hour", async () => {
    await open();
    fireEvent.click(row("game_time"));
    const three = gameTimeChoices(["03:00"], Date.now())[0];
    fireEvent.click(within(dialog()).getByRole("tab", { name: three.label }));
    apiMock.commissionerAction.mockResolvedValue(ok({ changed: true, game_time_utc: "03:00", next_due_at: COMMISSIONER_NEXT_DUE }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save game time" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("Games now run at");
    expect(apiMock.commissionerAction).toHaveBeenCalledWith(ID, "game-time", { game_hour: 3, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  });

  it("gives more time and sends the game time it was looking at", async () => {
    await open();
    fireEvent.click(row("extend"));
    fireEvent.click(within(dialog()).getByRole("tab", { name: "48 hours" }));
    apiMock.commissionerAction.mockResolvedValue(ok({ changed: true, next_due_at: COMMISSIONER_NEXT_DUE, extended_hours: 48 }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Give more time" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("Everyone has 48 more hours.");
    expect(apiMock.commissionerAction).toHaveBeenCalledWith(ID, "extend", { hours: 48, expected_next_due_at: COMMISSIONER_NEXT_DUE });
  });

  it("stale reloads, says the game time changed and keeps the choice", async () => {
    await open();
    fireEvent.click(row("extend"));
    fireEvent.click(within(dialog()).getByRole("tab", { name: "48 hours" }));
    apiMock.commissionerAction.mockResolvedValue(refuse("stale", "The league changed since you last looked."));
    const reads = apiMock.getLeagueHome.mock.calls.length;
    fireEvent.click(within(dialog()).getByRole("button", { name: "Give more time" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("The game time changed. Check the new time and try again.");
    expect(within(dialog()).getByRole("tab", { name: "48 hours" })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(apiMock.getLeagueHome.mock.calls.length).toBeGreaterThan(reads));
  });

  it("sends once on a double tap", async () => {
    await open();
    fireEvent.click(row("extend"));
    let release: (v: unknown) => void = () => undefined;
    apiMock.commissionerAction.mockReturnValue(new Promise((r) => { release = r; }));
    const button = within(dialog()).getByRole("button", { name: "Give more time" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(apiMock.commissionerAction).toHaveBeenCalledTimes(1);
    await act(async () => release(ok({ changed: true, next_due_at: COMMISSIONER_NEXT_DUE })));
    expect(await screen.findByTestId("commissioner-done")).toBeInTheDocument();
  });

  it.each([
    ["too_late", "The next game is about to run. Try again after it."],
    ["busy", "A game is being played right now. Try again in a minute."],
    ["limit_reached", "The next game was already pushed back as far as it can go."],
    ["paused", "The league is paused. Resume it first."],
    ["not_host", "Only the commissioner can do that."],
    ["not_started", "The league is still drafting. This works once the season starts."],
    ["league_complete", "The season is over."],
    ["commissioner_unavailable", "Commissioner tools are not set up yet."],
  ])("says %s in plain words and keeps the pick", async (reason, text) => {
    await open();
    fireEvent.click(row("week_length"));
    fireEvent.click(within(dialog()).getByRole("tab", { name: "24h Fast" }));
    apiMock.commissionerAction.mockResolvedValue(refuse(reason));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save week length" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(text);
    expect(within(dialog()).getByRole("tab", { name: "24h Fast" })).toHaveAttribute("aria-selected", "true");
  });

  it("a lost connection says Try again and keeps the choice", async () => {
    await open();
    fireEvent.click(row("week_length"));
    fireEvent.click(within(dialog()).getByRole("tab", { name: "24h Fast" }));
    apiMock.commissionerAction.mockRejectedValue(new Error("offline"));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save week length" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(/Try again/);
    expect(within(dialog()).getByRole("tab", { name: "24h Fast" })).toHaveAttribute("aria-selected", "true");
  });

  it("renames the league, and keeps the typed name when the name is refused", async () => {
    await open();
    fireEvent.click(row("rename"));
    const input = within(dialog()).getByLabelText("League name");
    fireEvent.change(input, { target: { value: "Fresh Name" } });
    apiMock.commissionerAction.mockRejectedValueOnce(Object.assign(new Error("That name is not allowed."), { status: 422 }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save name" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent("That name is not allowed.");
    expect(within(dialog()).getByLabelText("League name")).toHaveValue("Fresh Name");
    apiMock.commissionerAction.mockResolvedValue(ok({ changed: true, name: "Fresh Name" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Save name" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("The league is now called Fresh Name.");
    expect(apiMock.commissionerAction).toHaveBeenLastCalledWith(ID, "rename", { name: "Fresh Name" });
  });

  it("pauses and says when it starts again by itself", async () => {
    await open();
    fireEvent.click(row("pause"));
    expect(dialog()).toHaveTextContent("14 of 14 pause days left this season");
    apiMock.commissionerAction.mockResolvedValue(ok({ changed: true, paused: true, resumes_by: "2027-01-19T02:00:00Z" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Pause the league" }));
    const done = await screen.findByTestId("commissioner-done");
    expect(done).toHaveTextContent("The league is paused.");
    expect(done).toHaveTextContent("It starts again by itself by");
    expect(apiMock.commissionerAction).toHaveBeenCalledWith(ID, "pause", undefined);
  });
});

describe("the teams", () => {
  it("a person's team offers hand to AI GM, make commissioner and remove; only remove is red", async () => {
    await open();
    expect(within(screen.getByTestId("commissioner-teams")).getByTestId("commissioner-team-t1")).not.toHaveAttribute("href");
    fireEvent.click(screen.getByTestId("commissioner-team-t2"));
    const d = dialog();
    expect(within(d).getAllByRole("button").map((b) => b.textContent).filter((t) => t && !/^(Close|Back)/.test(t))).toEqual(["Hand to AI GM", "Make commissioner", "Remove"]);
    expect(within(d).getByRole("button", { name: "Remove" }).className).toMatch(/danger/);
    expect(within(d).getByRole("button", { name: "Hand to AI GM" }).className).not.toMatch(/danger/);
    expect(within(d).getByRole("button", { name: "Make commissioner" }).className).not.toMatch(/danger/);
  });

  it("remove asks in plain words first, then removes", async () => {
    await open();
    fireEvent.click(screen.getByTestId("commissioner-team-t2"));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Remove" }));
    expect(apiMock.commissionerAction).not.toHaveBeenCalled();
    expect(screen.getByTestId("commissioner-confirm")).toHaveTextContent("cannot come back unless you invite them back");
    apiMock.commissionerAction.mockResolvedValue(ok({ team_id: "t2", barred: true }));
    fireEvent.click(within(screen.getByTestId("commissioner-confirm")).getByRole("button", { name: "Remove" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("Blitz Bros");
    expect(apiMock.commissionerAction).toHaveBeenCalledWith(ID, "teams/t2/remove", undefined);
  });

  it("make commissioner asks first and can be kept as it is", async () => {
    await open();
    fireEvent.click(screen.getByTestId("commissioner-team-t3"));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Make commissioner" }));
    expect(screen.getByTestId("commissioner-confirm")).toHaveTextContent("you lose them");
    fireEvent.click(screen.getByRole("button", { name: "Keep as it is" }));
    expect(apiMock.commissionerAction).not.toHaveBeenCalled();
    expect(within(dialog()).getByRole("button", { name: "Hand to AI GM" })).toBeInTheDocument();
    fireEvent.click(within(dialog()).getByRole("button", { name: "Make commissioner" }));
    apiMock.commissionerAction.mockResolvedValue(ok({ team_id: "t3", is_host: true }));
    fireEvent.click(within(screen.getByTestId("commissioner-confirm")).getByRole("button", { name: "Make commissioner" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("is the commissioner now");
    expect(apiMock.commissionerAction).toHaveBeenCalledWith(ID, "teams/t3/make-commissioner", undefined);
  });

  it("hands a team to an AI GM in one step", async () => {
    await open();
    fireEvent.click(screen.getByTestId("commissioner-team-t2"));
    apiMock.commissionerAction.mockResolvedValue(ok({ team_id: "t2", barred: false }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Hand to AI GM" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("An AI GM runs Blitz Bros now.");
  });

  it("an AI team can be opened, an open one closed, a removed person invited back", async () => {
    await open();
    fireEvent.click(screen.getByTestId("commissioner-team-t4"));
    expect(within(dialog()).getAllByRole("button").map((b) => b.textContent)).toContain("Open for a new manager");
    expect(within(dialog()).queryByRole("button", { name: "Remove" })).toBeNull();
    apiMock.commissionerAction.mockResolvedValue(ok({ changed: true, team_id: "t4" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Open for a new manager" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("Waiver Wolves is open.");
    expect(apiMock.commissionerAction).toHaveBeenCalledWith(ID, "teams/t4/open", undefined);
  });

  it("shows open and invite back on a league with an open team", async () => {
    await open(HOME_COMMISSIONER_OPEN_SEAT);
    expect(screen.getByTestId("commissioner-team-t4")).toHaveTextContent("Open for a new manager");
    fireEvent.click(screen.getByTestId("commissioner-team-t4"));
    apiMock.commissionerAction.mockResolvedValue(ok({ changed: true, team_id: "t4" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Close the seat" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("Waiver Wolves is closed.");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByTestId("commissioner-team-t3"));
    apiMock.commissionerAction.mockResolvedValue(ok({ team_id: "t3" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Invite back" }));
    expect(await screen.findByTestId("commissioner-done")).toHaveTextContent("Hail Mary FC is open for the person you removed to come back.");
    expect(apiMock.commissionerAction).toHaveBeenLastCalledWith(ID, "teams/t3/invite-back", undefined);
  });

  it.each([
    ["seat_not_found", "There is no one on that team."],
    ["cannot_remove_self", "You cannot remove yourself. Make someone else commissioner, or leave the league."],
    ["person_in_seat", "A person runs that team. Remove them first."],
    ["not_active_member", "That person is not an active manager in this league."],
    ["cannot_transfer_self", "You are already the commissioner."],
  ])("says %s in plain words and goes back to the choices", async (reason, text) => {
    await open();
    fireEvent.click(screen.getByTestId("commissioner-team-t2"));
    apiMock.commissionerAction.mockResolvedValue(refuse(reason));
    fireEvent.click(within(dialog()).getByRole("button", { name: "Hand to AI GM" }));
    expect(await within(dialog()).findByRole("alert")).toHaveTextContent(text);
    expect(within(dialog()).getByRole("button", { name: "Hand to AI GM" })).toBeInTheDocument();
  });
});

describe("the lobby's rules, before the start", () => {
  const lobbyAnswer = (l: object) => ({ ok: true, reason: "", lobby: l });

  it("the host picks playoff teams in Edit settings, and the draft order is not there any more", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_RULES_AS_HOST));
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: true, reason: "", changed: [], lobby: LOBBY_RULES_AS_HOST });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-rules")).toHaveTextContent("Playoffs6 teams");
    fireEvent.click(await screen.findByRole("button", { name: "Edit settings" }));
    fireEvent.click(within(await screen.findByRole("tablist", { name: "Playoff teams" })).getByRole("tab", { name: "8" }));
    expect(screen.queryByRole("tablist", { name: "Draft order" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(apiMock.editSimLobbySettings).toHaveBeenCalled());
    const body = apiMock.editSimLobbySettings.mock.calls[0][1];
    expect(body.playoff_teams).toBe(8);
    expect(body.draft_order).toBeUndefined();
    expect(body.draft).toBeUndefined();
  });

  it("the host sets the draft order by moving people in the draft card's sheet, and only that is sent", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_RULES_AS_HOST));
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: true, reason: "", changed: [], lobby: LOBBY_RULES_AS_HOST });
    render(<SimLobbyDetail code="K7QX2M" />);
    const card = await screen.findByTestId("draft-card");
    fireEvent.click(within(card).getByRole("button", { name: "Change" }));
    fireEvent.click(within(await screen.findByRole("tablist", { name: "Draft order" })).getByRole("tab", { name: "Set the order" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Blitz Bros up" }));
    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(apiMock.editSimLobbySettings).toHaveBeenCalled());
    expect(apiMock.editSimLobbySettings.mock.calls[0][1]).toEqual({ draft_order: { mode: "set", order: ["ref-bbbb2", "ref-aaaa1", "ref-cccc3"] } });
  });

  it("a member sees the playoff rule in the summary and the draft in its own card, and cannot edit them", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_RULES_AS_MEMBER));
    render(<SimLobbyDetail code="K7QX2M" />);
    const rules = await screen.findByTestId("friend-rules");
    expect(rules).toHaveTextContent("Playoffs6 teams");
    expect(rules).not.toHaveTextContent("Order");  // the draft card holds it
    expect(screen.getByTestId("rule-row-order")).toHaveTextContent("OrderBlitz Bros, Sunday Crew, Hail Mary FC");
    fireEvent.click(screen.getByTestId("rule-row-order-toggle"));
    expect(screen.getByTestId("rule-detail-order")).toHaveTextContent("Set by the commissioner: Blitz Bros, Sunday Crew, Hail Mary FC");  // the full sentence is behind the row
    expect(within(screen.getByTestId("draft-card")).queryByRole("button", { name: "Change" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit settings" })).toBeNull();
  });
});

describe("taking an open team with the league code", () => {
  const lobbyAnswer = (l: object) => ({ ok: true, reason: "", lobby: l });

  it("lists the open teams, says you take it as it stands, and sends the seat", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_STARTED_OPEN_SEATS));
    apiMock.joinSimLobby.mockResolvedValue(ok({ team_id: "t4", lobby: { ...LOBBY_STARTED_OPEN_SEATS, is_member: true, league_id: "L9" } }));
    render(<SimLobbyDetail code="K7QX2M" />);
    const box = await screen.findByTestId("friend-open-seats");
    expect(box).toHaveTextContent("You take the team as it stands: its players, its record and its name.");
    expect(within(box).getByRole("button", { name: "Take this team" })).toBeDisabled();
    fireEvent.click(within(box).getByRole("button", { name: "Waiver Wolves" }));
    fireEvent.click(within(box).getByRole("button", { name: "Take this team" }));
    await waitFor(() => expect(apiMock.joinSimLobby).toHaveBeenCalledWith("K7QX2M", "", "t4"));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sim-leagues/L9"));
  });

  it("one open team is picked already", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_STARTED_ONE_OPEN_SEAT));
    render(<SimLobbyDetail code="K7QX2M" />);
    const box = await screen.findByTestId("friend-open-seats");
    expect(within(box).getByRole("button", { name: "Take this team" })).toBeEnabled();
  });

  it.each([
    ["seat_taken", "Someone else took that team first. Pick another."],
    ["no_open_seats", "This league has no open teams."],
    ["removed_from_league", "You were removed from this league. The commissioner can invite you back."],
    ["lobby_full", "That league is full."],
    ["lobby_started", "This league has already started."],
  ])("says %s in plain words and keeps the pick", async (reason, text) => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_STARTED_OPEN_SEATS));
    apiMock.joinSimLobby.mockResolvedValue({ ok: false, reason, lobby: LOBBY_STARTED_OPEN_SEATS });
    render(<SimLobbyDetail code="K7QX2M" />);
    const box = await screen.findByTestId("friend-open-seats");
    fireEvent.click(within(box).getByRole("button", { name: "Hail Mary FC" }));
    fireEvent.click(within(box).getByRole("button", { name: "Take this team" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(within(screen.getByTestId("friend-open-seats")).getByRole("button", { name: "Hail Mary FC, picked" })).toBeInTheDocument();
  });

  it("a league with no open team, and a removed person, are told plainly", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_STARTED_NO_OPEN_SEATS));
    const first = render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByText("No open teams")).toBeInTheDocument();
    expect(screen.queryByTestId("friend-drafting")).toBeNull();
    first.unmount();
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_STARTED_REMOVED));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByText("You were removed from this league")).toBeInTheDocument();
  });
});

describe("the players page", () => {
  it("tells a member the league is paused", async () => {
    const { SimLeaguePlayers } = await import("./SimLeaguePlayers");
    apiMock.getLeagueHome.mockResolvedValue(HOME_MEMBER_PAUSED);
    apiMock.getLeagueFreeAgents.mockResolvedValue(freeAgents);
    render(<SimLeaguePlayers id={ID} />);
    expect(await screen.findByTestId("friend-paused")).toHaveTextContent("The league is paused.");
  });
});
