import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FRIEND_LOBBY_OPTIONS } from "@/lib/simFriendFixtures";
import { day } from "@/lib/simLeagueFixtures";
import {
  FREE_AGENTS_BIDDING, FREE_AGENTS_DEFAULT, FREE_AGENTS_ROLLING, LINEUP_BIDDING, LINEUP_DEFAULT, LINEUP_ROLLING, LOBBY_WAIVER_AS_MEMBER, LOBBY_WAIVER_BIDDING,
  LOBBY_WAIVER_DEFAULT, WAIVER_LOG_BIDDING, WAIVER_LOG_EMPTY_BIDDING, WAIVER_LOG_ROLLING,
} from "@/lib/simFriendWaiversFixtures";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  // These tests are about today's league pages: the solo screens answer "not available", so the page draws as it always did.
  getSimGame: () => Promise.resolve({ ok: true, reason: "not_available" }),
  getLeagueHome: vi.fn(),
  getLeagueLineup: vi.fn(),
  getLeagueFreeAgents: vi.fn(),
  getLeagueTransactions: vi.fn(),
  sendLeagueCommand: vi.fn(),
  getSimLobby: vi.fn(),
  getSimLobbyOptions: vi.fn(),
  editSimLobbySettings: vi.fn(),
  getSimLobbyDraftQueue: vi.fn(),
  putSimLobbyDraftQueue: vi.fn(),
  getSimPoolPlayers: vi.fn(),
  listMySimLobbies: vi.fn(),
  leaveSimLobby: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLeagueLineup } from "./SimLeagueLineup";
import { SimLeaguePlayers } from "./SimLeaguePlayers";
import { SimLobbyDetail } from "./SimLobbyContent";

/** Every player row's line as read on screen: position first, then the facts. */
const rowLines = (root: HTMLElement = document.body) => within(root).getAllByTestId("row-meta-parts").map((el) => (el.textContent ?? "").replace(/\u00a0/g, " "));

const ID = "11111111-1111-4111-8111-111111111111";
const lobbyAnswer = (l: object) => ({ ok: true, reason: "", lobby: l });

beforeEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  apiMock.getLeagueHome.mockResolvedValue(day());
  apiMock.getLeagueTransactions.mockResolvedValue(WAIVER_LOG_BIDDING);
  apiMock.sendLeagueCommand.mockResolvedValue({ ok: true, reason: "", week: 9, claim_id: "c1" });
});

describe("the waiver rule on the rules page", () => {
  it("the commissioner picks Bidding and a budget size, and only the change is sent", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_WAIVER_DEFAULT));
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    apiMock.editSimLobbySettings.mockResolvedValue({ ok: true, reason: "", changed: [], lobby: LOBBY_WAIVER_BIDDING });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-rules")).toHaveTextContent("WaiversWorst record first");
    fireEvent.click(await screen.findByRole("button", { name: "Edit settings" }));
    const rule = await screen.findByRole("tablist", { name: "Waiver rule" });
    expect(within(rule).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Worst first", "Rolling", "Bidding (FAAB)"]);
    expect(screen.queryByRole("tablist", { name: "Season budget" })).toBeNull();
    fireEvent.click(within(rule).getByRole("tab", { name: "Bidding (FAAB)" }));
    expect(screen.getByTestId("friend-note-waiver")).toHaveTextContent("Every team has a season budget and puts a hidden bid on a claim.");
    const budget = screen.getByRole("tablist", { name: "Season budget" });
    expect(within(budget).getAllByRole("tab").map((t) => t.textContent)).toEqual(["100", "200"]);
    expect(screen.getByTestId("friend-note-waiver-budget")).toHaveTextContent("Budget is not money.");
    fireEvent.click(within(budget).getByRole("tab", { name: "200" }));
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(apiMock.editSimLobbySettings).toHaveBeenCalled());
    expect(apiMock.editSimLobbySettings.mock.calls[0][1]).toEqual({ waiver_mode: "bidding", waiver_budget: 200 });
  });

  it("with Bidding already chosen the editor opens on it and a save without a change sends nothing", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_WAIVER_BIDDING));
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-rules")).toHaveTextContent("WaiversBidding (FAAB)");
    fireEvent.click(screen.getByTestId("rule-row-waiver-toggle"));
    expect(screen.getByTestId("rule-detail-waiver")).toHaveTextContent("Bidding (FAAB): a budget of 100 a season, the highest hidden bid wins");
    fireEvent.click(await screen.findByRole("button", { name: "Edit settings" }));
    const rule = await screen.findByRole("tablist", { name: "Waiver rule" });
    expect(within(rule).getByRole("tab", { name: "Bidding (FAAB)" })).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("tablist", { name: "Season budget" })).getByRole("tab", { name: "100" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("button", { name: "Save settings" })).toBeDisabled();
  });

  it("a member reads the rule in the summary before joining the draft and cannot edit it", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer(LOBBY_WAIVER_AS_MEMBER));
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-rules")).toHaveTextContent("WaiversBidding (FAAB)");
    fireEvent.click(screen.getByTestId("rule-row-waiver-toggle"));
    expect(screen.getByTestId("rule-detail-waiver")).toHaveTextContent("Bidding (FAAB): a budget of 100 a season, the highest hidden bid wins");
    expect(screen.queryByRole("button", { name: "Edit settings" })).toBeNull();
  });

  it("a server that sends no waiver block draws no waiver controls and no rule line", async () => {
    apiMock.getSimLobby.mockResolvedValue(lobbyAnswer({ ...LOBBY_WAIVER_DEFAULT, rules: { ...LOBBY_WAIVER_DEFAULT.rules, waiver: undefined } }));
    apiMock.getSimLobbyOptions.mockResolvedValue(FRIEND_LOBBY_OPTIONS);
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("friend-rules")).not.toHaveTextContent("Waivers");
    fireEvent.click(await screen.findByRole("button", { name: "Edit settings" }));
    await screen.findByTestId("friend-settings-editor");
    expect(screen.queryByRole("tablist", { name: "Waiver rule" })).toBeNull();
  });
});

describe("the claim sheet", () => {
  it("a bidding league shows what is left, takes a bid, holds it to the money left and sends it", async () => {
    apiMock.getLeagueFreeAgents.mockResolvedValue(FREE_AGENTS_BIDDING);
    render(<SimLeaguePlayers id={ID} />);
    expect(await screen.findByText("Finn Ross")).toBeInTheDocument();
    expect(screen.getByTestId("league-wire")).toHaveTextContent("Budget: 12 of 100 left");
    fireEvent.click(screen.getByRole("button", { name: "Claim Finn Ross" }));
    const sheet = await screen.findByRole("dialog");
    const field = within(sheet).getByRole("textbox", { name: "Your bid" });
    expect(field).toHaveValue("0");
    fireEvent.change(field, { target: { value: "40" } });
    expect(field).toHaveValue("12");
    expect(within(sheet).getByTestId("sim-bid-note")).toHaveTextContent("You have 12 left, so a bid can be 12 at most.");
    fireEvent.change(field, { target: { value: "8" } });
    expect(within(sheet).getByTestId("sim-bid-note")).toHaveTextContent("The highest bid wins and pays its bid. Nobody sees your bid. 0 is allowed.");
    fireEvent.click(within(sheet).getByRole("button", { name: "Raise the bid by 5" }));
    expect(field).toHaveValue("10");
    fireEvent.click(within(sheet).getByRole("button", { name: "Raise the bid by 5" }));
    expect(field).toHaveValue("12");
    expect(within(sheet).getByRole("button", { name: "Raise the bid by 5" })).toBeDisabled();
    fireEvent.click(within(sheet).getByRole("button", { name: "Lower the bid by 5" }));
    expect(field).toHaveValue("10");
    fireEvent.click(within(sheet).getByRole("button", { name: "Claim" }));
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(1));
    expect(apiMock.sendLeagueCommand.mock.calls[0][1]).toMatchObject({ kind: "claim", add: "f1", bid: 10, expected_week: 9 });
  });

  it("an empty bid cannot be sent", async () => {
    apiMock.getLeagueFreeAgents.mockResolvedValue(FREE_AGENTS_BIDDING);
    render(<SimLeaguePlayers id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Claim Finn Ross" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.change(within(sheet).getByRole("textbox", { name: "Your bid" }), { target: { value: "" } });
    expect(within(sheet).getByRole("button", { name: "Claim" })).toBeDisabled();
  });

  it("a rolling league shows the place in the order, no bid field and no bid sent", async () => {
    apiMock.getLeagueFreeAgents.mockResolvedValue(FREE_AGENTS_ROLLING);
    apiMock.getLeagueTransactions.mockResolvedValue(WAIVER_LOG_ROLLING);
    render(<SimLeaguePlayers id={ID} />);
    expect(await screen.findByTestId("league-wire")).toHaveTextContent("3rd in the claim order");
    fireEvent.click(screen.getByRole("button", { name: "Claim Finn Ross" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).queryByTestId("sim-bid-field")).toBeNull();
    expect(within(sheet).getByText("3rd in the claim order")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Claim" }));
    await waitFor(() => expect(apiMock.sendLeagueCommand).toHaveBeenCalledTimes(1));
    expect(apiMock.sendLeagueCommand.mock.calls[0][1]).not.toHaveProperty("bid");
  });

  it("the default rule draws nothing new: no budget line, no bid field, no results list", async () => {
    apiMock.getLeagueFreeAgents.mockResolvedValue(FREE_AGENTS_DEFAULT);
    render(<SimLeaguePlayers id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Claim Finn Ross" }));
    const sheet = await screen.findByRole("dialog");
    expect(screen.queryByTestId("league-wire")).toBeNull();
    expect(within(sheet).queryByTestId("sim-bid-field")).toBeNull();
    expect(screen.queryByTestId("league-waiver-log")).toBeNull();
    expect(apiMock.getLeagueTransactions).not.toHaveBeenCalled();
  });

  it("a bid the server refuses shows the server's own words", async () => {
    apiMock.getLeagueFreeAgents.mockResolvedValue(FREE_AGENTS_BIDDING);
    apiMock.sendLeagueCommand.mockResolvedValue({ ok: false, reason: "bid_too_high", message: "You have 9 left, so a bid can be 9 at most.", left: 9 });
    render(<SimLeaguePlayers id={ID} />);
    fireEvent.click(await screen.findByRole("button", { name: "Claim Finn Ross" }));
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Claim" }));
    expect(await screen.findByText("You have 9 left, so a bid can be 9 at most.")).toBeInTheDocument();
  });
});

describe("pending claims and results", () => {
  it("shows the budget left over the claims, each bid, the order they were added and a warning when the bids add up to too much", async () => {
    apiMock.getLeagueLineup.mockResolvedValue(LINEUP_BIDDING);
    render(<SimLeagueLineup id={ID} />);
    expect(await screen.findByText("Wade Moss")).toBeInTheDocument();
    expect(screen.getByTestId("league-wire")).toHaveTextContent("Budget: 12 of 100 left");
    expect(rowLines()).toContainEqual(expect.stringContaining("First choice · Bid 9 · Drops Tad Wells"));
    expect(rowLines()).toContainEqual(expect.stringContaining("Second choice · Bid 4 · Nobody dropped"));
    expect(screen.getByText("Your bids add up to more than you have left. They settle in the order you added them.")).toBeInTheDocument();
  });

  it("a rolling league shows the place and the choice order without bids", async () => {
    apiMock.getLeagueLineup.mockResolvedValue(LINEUP_ROLLING);
    render(<SimLeagueLineup id={ID} />);
    expect(await screen.findByTestId("league-wire")).toHaveTextContent("3rd in the claim order");
    expect(rowLines()).toContainEqual(expect.stringContaining("First choice · Drops Tad Wells"));
    expect(screen.queryByText(/Bid /)).toBeNull();
  });

  it("the default rule shows its claims exactly as before", async () => {
    apiMock.getLeagueLineup.mockResolvedValue(LINEUP_DEFAULT);
    render(<SimLeagueLineup id={ID} />);
    expect(await screen.findByText("Drops Tad Wells")).toBeInTheDocument();
    expect(screen.getByText("Nobody dropped")).toBeInTheDocument();
    expect(screen.queryByTestId("league-wire")).toBeNull();
    expect(screen.queryByText(/choice/)).toBeNull();
  });

  it("lists the winning bids of the league and what happened to your own claims last game", async () => {
    apiMock.getLeagueFreeAgents.mockResolvedValue(FREE_AGENTS_BIDDING);
    render(<SimLeaguePlayers id={ID} />);
    const log = await screen.findByTestId("league-waiver-log");
    expect(within(log).getByText("Your claims last game")).toBeInTheDocument();
    expect(rowLines(log)).toContainEqual(expect.stringContaining("Another team got him first · Bid 6"));
    expect(within(log).getByText("Won")).toBeInTheDocument();
    expect(rowLines(log)).toContainEqual(expect.stringContaining("Sunday Crew · Week 8"));
    expect(within(log).getAllByText("Bid 31")).toHaveLength(2);  // your own win, and the winning bid in the league list
    expect(rowLines(log)).toContainEqual(expect.stringContaining("Blitz Bros · Week 8 · Dropped Cal Dorn"));
    expect(within(log).getByText("Bid 0")).toBeInTheDocument();
  });

  it("says so plainly when nobody has added a player yet", async () => {
    apiMock.getLeagueFreeAgents.mockResolvedValue(FREE_AGENTS_BIDDING);
    apiMock.getLeagueTransactions.mockResolvedValue(WAIVER_LOG_EMPTY_BIDDING);
    render(<SimLeaguePlayers id={ID} />);
    const log = await screen.findByTestId("league-waiver-log");
    expect(within(log).getByText("Nobody has added a player off waivers yet.")).toBeInTheDocument();
    expect(within(log).queryByText("Your claims last game")).toBeNull();
  });
});
