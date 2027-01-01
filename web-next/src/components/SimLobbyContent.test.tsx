import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SimLobby, SimLobbyOptions } from "@/lib/simLobby";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  listSimLobbies: vi.fn(),
  getSimLobbyOptions: vi.fn(),
  getSimLobby: vi.fn(),
  createSimLobby: vi.fn(),
  joinSimLobby: vi.fn(),
  leaveSimLobby: vi.fn(),
  deleteSimLobby: vi.fn(),
  startSimLobby: vi.fn(),
  enterSimLobby: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLobbyCreate, SimLobbyDetail, SimLobbyHub } from "./SimLobbyContent";

function lobby(over: Partial<SimLobby> = {}): SimLobby {
  return {
    code: "K7QX2M", name: "Sunday Scaries", visibility: "invite", week_hours: 48, week_label: "Standard", season_days: 34, teams: 12,
    seats_filled: 1, seats_open: 11, is_host: true, is_member: true, started: false, ai_seats: 11, can_start: false, game_id: null,
    members: [{ team_name: "scaredy cat", is_host: true, is_you: true }], ...over,
  };
}

const options: SimLobbyOptions = {
  ok: true, reason: "", is_premium: false, free_season_used: false, can_create: true, upsell: null, default_week_hours: 48, default_teams: 12,
  team_counts: [8, 10, 12, 14], name_max: 30, team_name_max: 40,
  week_hours: [{ hours: 24, label: "Fast", season_days: 17 }, { hours: 48, label: "Standard", season_days: 34 }, { hours: 72, label: "Slow", season_days: 51 }],
};

beforeEach(() => vi.clearAllMocks());

describe("public lobby list", () => {
  it("shows each public league with seats left and week length, and a tap opens it", async () => {
    apiMock.listSimLobbies.mockResolvedValue({ ok: true, reason: "", lobbies: [lobby({ name: "Gridiron Ghosts", seats_open: 9, visibility: "public", is_host: false })] });
    render(<SimLobbyHub />);
    const row = await screen.findByRole("button", { name: /Gridiron Ghosts, 9 spots left of 12, 48h weeks/ });
    fireEvent.click(row);
    expect(push).toHaveBeenCalledWith("/sim-lobby/K7QX2M");
  });

  it("filters by week length through the server, and an empty narrowed list keeps the row so All is one tap away", async () => {
    apiMock.listSimLobbies.mockResolvedValueOnce({ ok: true, reason: "", lobbies: [lobby({ visibility: "public", is_host: false })] });
    render(<SimLobbyHub />);
    await screen.findByRole("button", { name: /Sunday Scaries/ });
    apiMock.listSimLobbies.mockResolvedValue({ ok: true, reason: "", lobbies: [] });
    fireEvent.click(screen.getByRole("tab", { name: "24h Fast" }));
    await waitFor(() => expect(apiMock.listSimLobbies).toHaveBeenLastCalledWith(24));
    expect(await screen.findByText("No leagues at this pace")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "All" })).toBeInTheDocument();
  });

  it("hides the week-length row when there are no public leagues at all, with the create action still there", async () => {
    apiMock.listSimLobbies.mockResolvedValue({ ok: true, reason: "", lobbies: [] });
    render(<SimLobbyHub />);
    expect(await screen.findByText("No public leagues yet")).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "24h Fast" })).toBeNull();
    expect(screen.getByRole("button", { name: "Create a league" })).toBeInTheDocument();
  });

  it("joins by code only once six letters are typed", async () => {
    apiMock.listSimLobbies.mockResolvedValue({ ok: true, reason: "", lobbies: [] });
    render(<SimLobbyHub />);
    const input = await screen.findByLabelText("Have a friend's code?");
    const find = screen.getByRole("button", { name: "Find league" });
    expect(find).toBeDisabled();
    fireEvent.change(input, { target: { value: "k7q-x2m" } });
    expect(find).toBeEnabled();
    fireEvent.click(find);
    expect(push).toHaveBeenCalledWith("/sim-lobby/K7QX2M");
  });
});

describe("create form", () => {
  it("builds the request from the server's options and goes to the new lobby", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue(options);
    apiMock.createSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby() });
    render(<SimLobbyCreate />);
    expect(await screen.findByText("48h: a 17 week season runs about 34 days.")).toBeInTheDocument();
    expect(screen.getByText("Free season: unused")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create league" })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.click(screen.getByRole("tab", { name: "Public lobby" }));
    fireEvent.click(screen.getByRole("tab", { name: "72 hours" }));
    fireEvent.click(screen.getByRole("tab", { name: "10" }));
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sim-lobby/K7QX2M"));
    expect(apiMock.createSimLobby).toHaveBeenCalledWith({ name: "Sunday Scaries", visibility: "public", week_hours: 72, teams: 10, team_name: undefined });
  });

  it("keeps the form and shows the error inline when creating is refused", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue(options);
    apiMock.createSimLobby.mockResolvedValue({ ok: false, reason: "premium_required" });
    render(<SimLobbyCreate />);
    fireEvent.change(await screen.findByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday Scaries" } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Sunday Scaries")).toHaveValue("Sunday Scaries");
  });

  it("says a league needs Pro before any form, and still offers a friend's code", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue({ ...options, free_season_used: true, can_create: false });
    render(<SimLobbyCreate />);
    expect(await screen.findByText("Free season: used")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See Pro" })).toHaveAttribute("href", "/premium");
    expect(screen.queryByPlaceholderText("Sunday Scaries")).toBeNull();
    expect(screen.queryByRole("button", { name: "Create league" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Have a friend's code?"), { target: { value: "K7QX2M" } });
    fireEvent.click(screen.getByRole("button", { name: "Find league" }));
    expect(push).toHaveBeenCalledWith("/sim-lobby/K7QX2M");
  });

  it("offers no storyline, chat or draft-night controls that have no backend", async () => {
    apiMock.getSimLobbyOptions.mockResolvedValue(options);
    render(<SimLobbyCreate />);
    await screen.findByText("New sim league");
    expect(screen.queryByText(/Storyline/i)).toBeNull();
    expect(screen.queryByText(/More options/i)).toBeNull();
  });
});

describe("lobby detail", () => {
  it("shows the code on the spots-taken line, the invite actions, seats and who is in for the host, with Delete not Leave", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby() });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("lobby-code")).toHaveTextContent("K7QX2M");
    expect(screen.getByRole("button", { name: "Copy link" })).toBeInTheDocument();
    expect(screen.getByText("1 of 12 spots taken")).toBeInTheDocument();
    expect(screen.getByTestId("lobby-seats-legend")).toHaveTextContent("1 person, 11 AI");
    expect(screen.getByText("You, commissioner")).toBeInTheDocument();
    expect(screen.getByText("11 open seats")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Share link" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete league" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Leave league" })).toBeNull();
  });

  it("lets a visitor join with a team name and then shows the new seat", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby({ is_host: false, is_member: false }) });
    apiMock.joinSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby({ is_host: false, seats_filled: 2, seats_open: 10, members: [{ team_name: "scaredy cat", is_host: true, is_you: false }, { team_name: "Late Joiner", is_host: false, is_you: true }] }) });
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.change(await screen.findByPlaceholderText("Your Team"), { target: { value: "Late Joiner" } });
    fireEvent.click(screen.getByRole("button", { name: "Join league" }));
    expect(await screen.findByText("Late Joiner")).toBeInTheDocument();
    expect(apiMock.joinSimLobby).toHaveBeenCalledWith("K7QX2M", "Late Joiner");
    expect(screen.getByRole("button", { name: "Leave league" })).toBeInTheDocument();
  });

  it("disables Join on a full league and explains why", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby({ is_host: false, is_member: false, seats_open: 0, seats_filled: 12 }) });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByRole("button", { name: "Join league" })).toBeDisabled();
    expect(screen.getByText("That league is full.")).toBeInTheDocument();
  });

  it("folds a long member list behind Show all", async () => {
    const members = Array.from({ length: 10 }, (_, i) => ({ team_name: `Team ${i}`, is_host: i === 0, is_you: i === 0 }));
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby({ members, seats_filled: 10, seats_open: 2 }) });
    render(<SimLobbyDetail code="K7QX2M" />);
    await screen.findByText("Team 5");
    expect(screen.queryByText("Team 6")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show all 10" }));
    expect(screen.getByText("Team 9")).toBeInTheDocument();
  });

  it("a lobby the host deleted says so when the background refresh finds it gone", async () => {
    apiMock.getSimLobby.mockResolvedValueOnce({ ok: true, reason: "", lobby: lobby({ is_host: false, is_member: true, started: true }) });
    render(<SimLobbyDetail code="K7QX2M" />);
    await screen.findByText("Sunday Scaries");
    apiMock.getSimLobby.mockResolvedValue({ ok: false, reason: "lobby_not_found" });
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText("This league was deleted")).toBeInTheDocument();
  });

  it("an already-joined answer with no lobby in it opens the league they already have a seat in", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby({ is_host: false, is_member: false }) });
    apiMock.joinSimLobby.mockResolvedValue({ ok: false, reason: "already_joined" });
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.change(await screen.findByPlaceholderText("Your Team"), { target: { value: "Late Joiner" } });
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby({ is_host: false, is_member: true, seats_filled: 2 }) });
    fireEvent.click(screen.getByRole("button", { name: "Join league" }));
    expect(await screen.findByRole("button", { name: "Leave league" })).toBeInTheDocument();
  });

  it("shows a not found state for an unknown code", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: false, reason: "lobby_not_found" });
    render(<SimLobbyDetail code="ABCDEF" />);
    expect(await screen.findByText("League not found")).toBeInTheDocument();
  });
});

describe("start league", () => {
  const two = [{ team_name: "scaredy cat", is_host: true, is_you: true }, { team_name: "Late Joiner", is_host: false, is_you: false }];

  it("keeps Start league off until a second team has joined, with the reason", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby() });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByRole("button", { name: "Start the league" })).toBeDisabled();
    expect(screen.getByText("Waiting")).toBeInTheDocument();
    expect(screen.getByTestId("lobby-status-note")).toHaveTextContent("Starting needs 2 teams");
  });

  it("starts the league for the host and opens their draft", async () => {
    const waiting = lobby({ seats_filled: 2, seats_open: 10, ai_seats: 10, can_start: true, members: two });
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: waiting });
    apiMock.startSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: { ...waiting, started: true, can_start: false, game_id: "g-1" } });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByTestId("lobby-status-note")).toHaveTextContent("10 AI GMs fill the empty seats");
    fireEvent.click(screen.getByRole("button", { name: "Start the league" }));
    // Starting locks the lobby, so it asks first.
    expect(apiMock.startSimLobby).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/gm-game?game=g-1"));
    expect(apiMock.startSimLobby).toHaveBeenCalledWith("K7QX2M");
    expect(screen.getByText("Started")).toBeInTheDocument();
  });

  it("shows a clear error and stays put when the start is refused", async () => {
    const waiting = lobby({ seats_filled: 2, seats_open: 10, can_start: true, members: two });
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: waiting });
    apiMock.startSimLobby.mockResolvedValue({ ok: false, reason: "not_host" });
    render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    fireEvent.click(await screen.findByRole("button", { name: "Start the league" }));
    expect(await screen.findByText("Only the commissioner can do that.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });

  it("shows the retry state when storage is unavailable", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: false, reason: "sim_storage_unavailable" });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByRole("button", { name: /retry|try again/i })).toBeInTheDocument();
  });

  it("lets a member of a started league open the draft, creating their save the first time", async () => {
    const started = lobby({ is_host: false, started: true, seats_filled: 2, seats_open: 10, members: two });
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: started });
    apiMock.enterSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: { ...started, game_id: "g-2" } });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByText("Started")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Leave league" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open draft" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/gm-game?game=g-2"));
  });

  it("goes straight to a save the member already has, and blocks a new visitor from joining", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby({ started: true, game_id: "g-3", members: two }) });
    const { unmount } = render(<SimLobbyDetail code="K7QX2M" />);
    fireEvent.click(await screen.findByRole("button", { name: "Open draft" }));
    expect(push).toHaveBeenCalledWith("/gm-game?game=g-3");
    expect(apiMock.enterSimLobby).not.toHaveBeenCalled();
    unmount();
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: lobby({ is_host: false, is_member: false, started: true }) });
    render(<SimLobbyDetail code="K7QX2M" />);
    expect(await screen.findByRole("button", { name: "Join league" })).toBeDisabled();
    expect(screen.getByText("This league has already started.")).toBeInTheDocument();
  });
});
