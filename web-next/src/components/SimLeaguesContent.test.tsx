import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { day, emptyList, freeAgents, leagueSummary, lineup, lobby, openList, shortBenchTwist, standings, superflexTwist } from "@/lib/simLeagueFixtures";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  // These tests are about today's league pages: the solo screens answer "not available", so the page draws as it always did.
  getSimGame: () => Promise.resolve({ ok: true, reason: "not_available" }),
  listMyLeagues: vi.fn(),
  listOpenLeagues: vi.fn(),
  getLeagueHome: vi.fn(),
  getLeagueLineup: vi.fn(),
  getLeagueFreeAgents: vi.fn(),
  joinLeague: vi.fn(),
  leaveLeague: vi.fn(),
  sendLeagueCommand: vi.fn(),
  reportLeagueName: vi.fn(),
  getLeagueRank: vi.fn(),
  getGauntlet: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLeagueLineup } from "./SimLeagueLineup";
import { SimLeaguePlayers } from "./SimLeaguePlayers";
import { SimLeagueDetail, SimLeaguesHome } from "./SimLeaguesContent";

const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.getGauntlet.mockRejectedValue({ status: 404, message: "Not Found" }); // The Gauntlet is off here: its card draws nothing
  apiMock.getLeagueRank.mockResolvedValue({ ok: true, reason: "", has_rank: false, rank: { metal: "Bronze", step: "III", label: "Bronze III", points: 0, step_floor: 0, step_ceiling: 100, to_next: 100, next_label: "Bronze II", top_step: false }, place: { season: null, all_time: null }, last_result: null });
  vi.useRealTimers();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

describe("ranked leagues home", () => {
  it("shows this week's league with a countdown and seats, and joins with the typed team name", async () => {
    apiMock.listMyLeagues.mockResolvedValue(emptyList);
    apiMock.listOpenLeagues.mockResolvedValue(openList);
    apiMock.joinLeague.mockResolvedValue({ ok: true, reason: "", league: leagueSummary({ is_member: true }) });
    render(<SimLeaguesHome />);
    expect(await screen.findByText("Ranked Jan 4")).toBeInTheDocument();
    expect(screen.getByText("7 of 12 seats taken")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Your team name"), { target: { value: "  Lakeside   Lumberjacks " } });
    fireEvent.click(screen.getByRole("button", { name: "Join league" }));
    await waitFor(() => expect(apiMock.joinLeague).toHaveBeenCalledWith(ID, "Lakeside Lumberjacks"));
    expect(push).toHaveBeenCalledWith(`/sim-leagues/${ID}`);
  });

  it("says when the league is full and disables Join", async () => {
    apiMock.listMyLeagues.mockResolvedValue(emptyList);
    apiMock.listOpenLeagues.mockResolvedValue({ ok: true, reason: "", leagues: [leagueSummary({ people: 12, ai_seats: 0, seats_open: 0 })] });
    render(<SimLeaguesHome />);
    expect(await screen.findByText(/That league is full/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Join league" })).toBeDisabled();
  });

  it("lists current and past leagues you are in", async () => {
    apiMock.listMyLeagues.mockResolvedValue({ ok: true, reason: "", leagues: [leagueSummary({ id: "a", name: "Playing one", status: "playing", is_member: true, team_name: "Mine", day: 8 }), leagueSummary({ id: "b", name: "Done one", status: "complete", is_member: true, team_name: "Mine" })] });
    apiMock.listOpenLeagues.mockResolvedValue(emptyList);
    render(<SimLeaguesHome />);
    expect(await screen.findByText("Playing one")).toBeInTheDocument();
    expect(screen.getByText("Past leagues")).toBeInTheDocument();
    expect(screen.getByText("Done one")).toBeInTheDocument();
    expect(screen.getByText(/Day 9 of 17/)).toBeInTheDocument();
  });

  it("promises no ranked sign-up and no rank while Ranked is switched off, and still lists your friends leagues", async () => {
    apiMock.getLeagueRank.mockClear();
    apiMock.listMyLeagues.mockResolvedValue({ ok: true, reason: "", leagues: [leagueSummary({ id: "f", name: "Sunday crew", kind: "friends", status: "playing", is_member: true, team_name: "Mine" })] });
    apiMock.listOpenLeagues.mockResolvedValue({ ok: true, reason: "", leagues: [], ranked_open: false });
    const { unmount } = render(<SimLeaguesHome />);
    expect(await screen.findByText("Sunday crew")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Your leagues" })).toBeInTheDocument();
    expect(screen.queryByText(/ranked|Monday/i)).toBeNull();
    expect(apiMock.getLeagueRank).not.toHaveBeenCalled();
    unmount();
    apiMock.listMyLeagues.mockResolvedValue(emptyList);
    render(<SimLeaguesHome />);
    expect(await screen.findByText("You're not in a league")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Play with friends" })).toHaveAttribute("href", "/sim-lobby");
    expect(screen.queryByText(/ranked|Monday/i)).toBeNull();
  });

  it("shows no error and reads nothing more when the feature is off (404)", async () => {
    apiMock.listMyLeagues.mockRejectedValue({ status: 404, message: "Not Found" });
    apiMock.listOpenLeagues.mockRejectedValue({ status: 404, message: "Not Found" });
    render(<SimLeaguesHome />);
    expect(await screen.findByText("Ranked leagues are not open yet")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(/Try again/)).toBeNull();
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(apiMock.listMyLeagues).toHaveBeenCalledTimes(1);
  });

  it("treats missing tables like off", async () => {
    apiMock.listMyLeagues.mockResolvedValue({ ok: false, reason: "sim_storage_unavailable", message: "x" });
    apiMock.listOpenLeagues.mockResolvedValue({ ok: false, reason: "sim_storage_unavailable", message: "x" });
    render(<SimLeaguesHome />);
    expect(await screen.findByText("Ranked leagues are not open yet")).toBeInTheDocument();
  });

  it("offers Try again when the read fails", async () => {
    apiMock.listMyLeagues.mockRejectedValueOnce({ status: 500, message: "Request failed" });
    apiMock.listOpenLeagues.mockResolvedValue(openList);
    render(<SimLeaguesHome />);
    const again = await screen.findByRole("button", { name: "Try again" });
    apiMock.listMyLeagues.mockResolvedValue(emptyList);
    fireEvent.click(again);
    expect(await screen.findByText("Ranked Jan 4")).toBeInTheDocument();
  });
});

describe("one league", () => {
  it("shows the lobby: people, open AI seats and the time to start", async () => {
    apiMock.getLeagueHome.mockResolvedValue(lobby());
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByText("Lakeside Lumberjacks")).toBeInTheDocument();
    expect(screen.getAllByText("Open seat")).toHaveLength(8);
    expect(screen.getByText("4 people + 8 AI GMs")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Leave league/ })).toBeInTheDocument();
  });

  it("tells you when your own name is hidden", async () => {
    const l = lobby();
    l.lobby.seats[0].name_hidden = true;
    apiMock.getLeagueHome.mockResolvedValue(l);
    render(<SimLeagueDetail id={ID} />);
    expect((await screen.findAllByText(/Other people see your team as Team N/)).length).toBeGreaterThan(0);
  });

  it("shows the league day: day N of 17, tonight, last night, standings and one main button", async () => {
    apiMock.getLeagueHome.mockResolvedValue(day());
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByText("Day 9 of 17")).toBeInTheDocument();
    expect(await screen.findByText(/Last night: won 118 to 104/)).toBeInTheDocument();
    expect(screen.getByTestId("tonight-card")).toHaveTextContent("Redwood Badgers");
    expect(screen.getByTestId("tonight-card")).toHaveTextContent(/Game time/);
    expect(screen.getByRole("link", { name: "Review lineup" })).toHaveAttribute("href", `/sim-leagues/${ID}/lineup`);
  });

  it("offers only other people's names to report, never an AI team or yourself", async () => {
    apiMock.getLeagueHome.mockResolvedValue(day());
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    fireEvent.click(screen.getByRole("button", { name: "Report a team name" }));
    const sheet = within(await screen.findByRole("dialog"));
    const rows = standings();
    for (const r of rows.filter((x) => x.is_person && !x.is_you)) expect(sheet.getByRole("button", { name: r.name })).toBeInTheDocument();
    for (const r of rows.filter((x) => !x.is_person || x.is_you)) expect(sheet.queryByRole("button", { name: r.name })).toBeNull();
  });

  it("has no report button when every other team is an AI team", async () => {
    const d = day();
    d.standings = d.standings.map((r) => ({ ...r, is_person: r.is_you }));
    apiMock.getLeagueHome.mockResolvedValue(d);
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    expect(screen.queryByRole("button", { name: "Report a team name" })).toBeNull();
  });

  it("reports a name with a reason and confirms", async () => {
    apiMock.getLeagueHome.mockResolvedValue(day());
    apiMock.reportLeagueName.mockResolvedValue({ ok: true, reason: "" });
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    fireEvent.click(screen.getByRole("button", { name: "Report a team name" }));
    fireEvent.click(await screen.findByRole("button", { name: "Pike Street Owls" }));
    const send = await screen.findByRole("button", { name: "Send report" });
    expect(send).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Spam" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Send report" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    await waitFor(() => expect(apiMock.reportLeagueName).toHaveBeenCalledWith(ID, "1", "spam"));
    expect(await screen.findByText(/You will not see that name again/)).toBeInTheDocument();
  });

  it("says the seat is run by an AI GM and takes control back with a check_in command", async () => {
    const d = day();
    d.you.mode = "autopilot";
    apiMock.getLeagueHome.mockResolvedValue(d);
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: true, reason: "", week: 9 });
    render(<SimLeagueDetail id={ID} />);
    const take = await screen.findByRole("button", { name: "Take back control" });
    fireEvent.click(take);
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(1));
    const [leagueId, body] = apiMock.sendLeagueCommand.mock.calls[0];
    expect(leagueId).toBe(ID);
    expect(body).toMatchObject({ kind: "check_in", expected_week: 9 });
    expect(body.command_id).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it("shows the final page: champion, your finish and the final table", async () => {
    const d = day();
    d.league.status = "complete";
    d.league.phase = "complete";
    d.league.champion = "Harbor Foxes";
    d.league.champion_team_id = "2";
    d.tonight = null;
    apiMock.getLeagueHome.mockResolvedValue(d);
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByText("Champion: Harbor Foxes")).toBeInTheDocument();
    expect(screen.getByTestId("your-finish")).toHaveTextContent("You finished 3rd of 12");
    expect(screen.getByText("Final table")).toBeInTheDocument();
  });

  it("says plainly when sign-up closed or the league is gone", async () => {
    apiMock.getLeagueHome.mockResolvedValue({ ok: false, reason: "league_not_found" });
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByText("League not found")).toBeInTheDocument();
  });

  it("keeps the page on a failed refresh and offers Try again", async () => {
    apiMock.getLeagueHome.mockResolvedValueOnce(day());
    render(<SimLeagueDetail id={ID} />);
    await screen.findByText("Day 9 of 17");
    apiMock.getLeagueHome.mockRejectedValueOnce({ status: 500, message: "Request failed" });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(await screen.findByText(/Could not refresh/)).toBeInTheDocument();
    expect(screen.getByText("Day 9 of 17")).toBeInTheDocument();
  });
});

describe("lineup", () => {
  function setup() {
    apiMock.getLeagueHome.mockResolvedValue(day());
    apiMock.getLeagueLineup.mockResolvedValue(lineup());
  }

  it("shows starters, warnings, the bench and claims", async () => {
    setup();
    render(<SimLeagueLineup id={ID} />);
    expect(await screen.findByText("Quinn Parker")).toBeInTheDocument();
    expect(screen.getByTestId("lineup-warnings")).toHaveTextContent("Ray Dunn is out and will score 0.");
    expect(screen.getByText("Drops Tad Wells")).toBeInTheDocument();
    expect(screen.getByText("Walt Reed")).toBeInTheDocument();
  });

  it("sets a slot by hand and saves it once with the week and an id", async () => {
    setup();
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: true, reason: "", week: 9 });
    render(<SimLeagueLineup id={ID} />);
    await screen.findByText("Quinn Parker");
    expect(screen.getByRole("button", { name: "Save lineup" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /FLEX: empty/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByText("Walt Reed"));
    const save = screen.getByRole("button", { name: "Save lineup" });
    expect(save).toBeEnabled();
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(1));
    const body = apiMock.sendLeagueCommand.mock.calls[0][1];
    expect(body.kind).toBe("lineup");
    expect(body.expected_week).toBe(9);
    expect(body.slots[6]).toEqual(["FLEX", "w3"]);
  });

  it("reuses the same command id when the same tap is tried again after a network failure", async () => {
    setup();
    apiMock.sendLeagueCommand.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue({ ok: true, reason: "", duplicate: true });
    render(<SimLeagueLineup id={ID} />);
    await screen.findByText("Quinn Parker");
    fireEvent.click(screen.getByRole("button", { name: /FLEX: empty/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByText("Walt Reed"));
    fireEvent.click(screen.getByRole("button", { name: "Save lineup" }));
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save lineup" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Save lineup" }));
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(2));
    expect(apiMock.sendLeagueCommand.mock.calls[1][1].command_id).toBe(apiMock.sendLeagueCommand.mock.calls[0][1].command_id);
  });

  it("cancels a claim and cuts a player only after a confirm", async () => {
    setup();
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: true, reason: "", week: 9 });
    render(<SimLeagueLineup id={ID} />);
    await screen.findByText("Quinn Parker");
    fireEvent.click(screen.getByRole("button", { name: "Cancel the claim for Wade Moss" }));
    expect(apiMock.sendLeagueCommand).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Cancel claim" }));
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(1));
    expect(apiMock.sendLeagueCommand.mock.calls[0][1]).toMatchObject({ kind: "cancel_claim", id: "c10" });
    fireEvent.click(screen.getByRole("button", { name: "Cut Walt Reed" }));
    expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(1);
    fireEvent.click(await screen.findByRole("button", { name: "Cut" }));
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(2));
    expect(apiMock.sendLeagueCommand.mock.calls[1][1]).toMatchObject({ kind: "cut", player: "w3" });
  });

  it("closes every control near game time and says so", async () => {
    const d = day();
    d.league.commands_close_at = "2000-01-01T00:00:00Z";
    apiMock.getLeagueHome.mockResolvedValue(d);
    apiMock.getLeagueLineup.mockResolvedValue(lineup());
    render(<SimLeagueLineup id={ID} />);
    await screen.findByText("Quinn Parker");
    expect(screen.getAllByText(/Moves are closed until game time passes/).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Save lineup" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cut Walt Reed" })).toBeDisabled();
  });

  it("pulls the latest when the week moved on", async () => {
    setup();
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: false, reason: "week_mismatch", week: 10 });
    render(<SimLeagueLineup id={ID} />);
    await screen.findByText("Quinn Parker");
    fireEvent.click(screen.getByRole("button", { name: /FLEX: empty/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByText("Walt Reed"));
    fireEvent.click(screen.getByRole("button", { name: "Save lineup" }));
    expect(await screen.findByText(/The week moved on/)).toBeInTheDocument();
    await waitFor(() => expect(apiMock.getLeagueLineup).toHaveBeenCalledTimes(2));
  });
});

describe("players", () => {
  it("lists free agents with grades and claims one with a drop", async () => {
    apiMock.getLeagueHome.mockResolvedValue(day());
    apiMock.getLeagueFreeAgents.mockResolvedValue(freeAgents());
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: true, reason: "", week: 9, claim_id: "c1" });
    render(<SimLeaguePlayers id={ID} />);
    expect(await screen.findByText("Finn Ross")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Claim Finn Ross" }));
    expect(await screen.findByText(/Your roster is full \(16 of 16\)/)).toBeInTheDocument();
    const sheet = screen.getByRole("dialog");
    fireEvent.click(within(sheet).getByText("Tom Grant"));
    fireEvent.click(within(sheet).getByRole("button", { name: "Claim and drop" }));
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(1));
    expect(apiMock.sendLeagueCommand.mock.calls[0][1]).toMatchObject({ kind: "claim", add: "f1", drop: "t1", expected_week: 9 });
  });

  it("asks for the next page from what has loaded and asks again after a failure, never skipping one", async () => {
    apiMock.getLeagueHome.mockResolvedValue(day());
    const first = freeAgents({ total: 50, page_size: 25 });
    first.items = Array.from({ length: 25 }, (_, i) => ({ ...first.items[0], id: `p${i}`, name: `Player ${i}` }));
    apiMock.getLeagueFreeAgents.mockResolvedValueOnce(first);
    render(<SimLeaguePlayers id={ID} />);
    await screen.findByText("Player 0");
    apiMock.getLeagueFreeAgents.mockRejectedValueOnce({ status: 500, message: "Request failed" });
    fireEvent.click(screen.getByRole("button", { name: "Show 25 more" }));
    await waitFor(() => expect(apiMock.getLeagueFreeAgents).toHaveBeenLastCalledWith(ID, expect.objectContaining({ page: 2 })));
    const second = { ...first, page: 2, items: Array.from({ length: 25 }, (_, i) => ({ ...first.items[0], id: `q${i}`, name: `Later ${i}` })) };
    apiMock.getLeagueFreeAgents.mockResolvedValueOnce(second);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(apiMock.getLeagueFreeAgents).toHaveBeenLastCalledWith(ID, expect.objectContaining({ page: 2 })));
    expect(await screen.findByText("Later 0")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Show \d+ more$/ })).toBeNull();
  });
});

describe("season twist", () => {
  it("says the twist on the join card before joining, and draws nothing when the server sent none", async () => {
    apiMock.listMyLeagues.mockResolvedValue(emptyList);
    apiMock.listOpenLeagues.mockResolvedValue({ ok: true, reason: "", leagues: [leagueSummary({ twist: shortBenchTwist })] });
    const first = render(<SimLeaguesHome />);
    const line = await screen.findByTestId("twist-line");
    expect(line).toHaveTextContent("Short bench. Only 5 bench spots instead of 8");
    first.unmount();
    apiMock.listOpenLeagues.mockResolvedValue(openList);
    render(<SimLeaguesHome />);
    expect(await screen.findByTestId("open-league")).toBeInTheDocument();
    expect(screen.queryByTestId("twist-line")).toBeNull();
  });

  it("shows a Tag and one line on the league page, and the lobby says it too", async () => {
    apiMock.getLeagueHome.mockResolvedValue(day({ league: { ...day().league, twist: superflexTwist } }));
    const first = render(<SimLeagueDetail id={ID} />);
    const line = await screen.findByTestId("twist-line");
    expect(line).toHaveTextContent("Superflex");
    expect(line).toHaveTextContent("One extra starting spot");
    first.unmount();
    apiMock.getLeagueHome.mockResolvedValue(lobby({ league: leagueSummary({ twist: superflexTwist }) }));
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByTestId("lobby-card")).toHaveTextContent("One extra starting spot");
  });

  it("is the page as it was when the league has no twist", async () => {
    apiMock.getLeagueHome.mockResolvedValue(day());
    render(<SimLeagueDetail id={ID} />);
    expect(await screen.findByTestId("tonight-card")).toBeInTheDocument();
    expect(screen.queryByTestId("twist-line")).toBeNull();
  });
});
