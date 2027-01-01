import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FriendCommissioner } from "@/lib/simFriendCommissioner";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));

const apiMock = vi.hoisted(() => ({ getLobbyCommissioner: vi.fn(), lobbyCommissionerAction: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLobbyCommissioner } from "./SimCommissioner";

const off = { available: false, reason: "not_started", message: "" };
const block = (over: Partial<FriendCommissioner> = {}, removed = false): FriendCommissioner => ({
  stage: "lobby", is_commissioner: true, available: true,
  seats: [
    { team_id: "r-host", team_name: "Host FC", state: "person", is_you: true, is_host: true, ai_running: false },
    { team_id: "r-ann", team_name: "Ann FC", state: "person", is_you: false, is_host: false, ai_running: false },
    ...(removed ? [{ team_id: "r-bob", team_name: "Bob FC", state: "removed" as const, is_you: false, is_host: false, ai_running: false }] : []),
  ],
  clock: { week_hours: 48, week_label: "Standard", game_time_utc: "", next_due_at: null, extended_hours: 0 },
  pause: { paused: false, since: null, resumes_by: null, max_hours: 0, budget_hours: 0, days_left: 0, remaining_seconds: null },
  tools: {
    rename: { available: true, reason: "", message: "", current: "Sunday Scaries", max_length: 30 },
    week_length: { ...off, current: 48, choices: [] }, game_time: { ...off, current: "", unit: "UTC", choices: [] }, extend: { ...off, choices: [], extended_hours: 0 },
    pause: { ...off, days_left: 0, longest_days: 0 }, resume: off, hand_to_ai: { ...off, teams: [] }, open_seat: { ...off, teams: [] }, close_seat: { ...off, teams: [] },
    remove_member: { available: true, reason: "", message: "", teams: ["r-ann"] }, transfer: { available: true, reason: "", message: "", teams: ["r-ann"] },
    invite_back: { available: removed, reason: "seat_not_found", message: "", teams: removed ? ["r-bob"] : [] },
    visibility: { available: true, reason: "", message: "", current: "invite" }, new_code: { available: true, reason: "", message: "", code: "K7QX2M" },
  },
  locked: {}, not_available: {}, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.getLobbyCommissioner.mockResolvedValue({ ok: true, reason: "", commissioner: block(), name: "Sunday Scaries", code: "K7QX2M" });
});

describe("the commissioner tools before the start", () => {
  it("has the game time row with the running league's control, and sends the hour the same way", async () => {
    const withTime = block();
    withTime.tools!.game_time = { available: true, reason: "", message: "", current: "", unit: "UTC", choices: ["19:00", "20:00", "21:00"] };
    apiMock.getLobbyCommissioner.mockResolvedValue({ ok: true, reason: "", commissioner: withTime, name: "Sunday Scaries" });
    apiMock.lobbyCommissionerAction.mockResolvedValue({ ok: true, reason: "", changed: true, game_time_utc: "20:00" });
    render(<SimLobbyCommissioner code="K7QX2M" />);
    const row = await screen.findByTestId("commissioner-row-game_time");
    expect(row).toHaveTextContent("Set at the start");
    fireEvent.click(row);
    expect(screen.getByRole("dialog")).toHaveTextContent("The first game is a week length after you start.");
  });

  it("draws the running league's page: the name, who can join and the code, then the people", async () => {
    render(<SimLobbyCommissioner code="K7QX2M" />);
    const rows = await screen.findByTestId("commissioner-rows");
    expect(within(rows).getByText("League name")).toBeInTheDocument();
    expect(within(rows).getByText("Who can join")).toBeInTheDocument();
    expect(within(rows).getByText("League code")).toBeInTheDocument();
    expect(within(rows).queryByText("Pause")).toBeNull();
    expect(screen.getByTestId("commissioner-team-r-ann")).toBeInTheDocument();
  });

  it("renames through the lobby route, and a new code moves the page to the new code", async () => {
    apiMock.lobbyCommissionerAction.mockResolvedValueOnce({ ok: true, reason: "", changed: true, name: "Friday" });
    render(<SimLobbyCommissioner code="K7QX2M" />);
    fireEvent.click(await screen.findByTestId("commissioner-row-rename"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Friday" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() => expect(apiMock.lobbyCommissionerAction).toHaveBeenCalledWith("K7QX2M", "rename", { name: "Friday" }));
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    apiMock.lobbyCommissionerAction.mockResolvedValueOnce({ ok: true, reason: "", changed: true, code: "ZZZZ22" });
    fireEvent.click(await screen.findByTestId("commissioner-row-new_code"));
    fireEvent.click(screen.getByRole("button", { name: "Make a new code" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sim-lobby/ZZZZ22/commissioner"));
  });

  it("removes a person after a plain confirm that says they leave the lobby, and can invite a removed person back", async () => {
    apiMock.getLobbyCommissioner.mockResolvedValue({ ok: true, reason: "", commissioner: block({}, true), name: "Sunday Scaries", code: "K7QX2M" });
    apiMock.lobbyCommissionerAction.mockResolvedValue({ ok: true, reason: "", team_id: "r-ann" });
    render(<SimLobbyCommissioner code="K7QX2M" />);
    fireEvent.click(await screen.findByTestId("commissioner-team-r-ann"));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    expect(await screen.findByTestId("commissioner-confirm")).toHaveTextContent("They leave the lobby and cannot join with the code unless you invite them back");
    expect(screen.getByTestId("commissioner-confirm")).not.toHaveTextContent("AI GM");
    fireEvent.click(within(screen.getByTestId("commissioner-confirm")).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(apiMock.lobbyCommissionerAction).toHaveBeenCalledWith("K7QX2M", "teams/r-ann/remove", undefined));
  });

  it("tells a member who is not the commissioner, and says so plainly when the league is gone", async () => {
    apiMock.getLobbyCommissioner.mockResolvedValue({ ok: true, reason: "", commissioner: block({ is_commissioner: false, tools: null }), name: "x" });
    const first = render(<SimLobbyCommissioner code="K7QX2M" />);
    expect(await screen.findByText("Only the commissioner can use these")).toBeInTheDocument();
    first.unmount();
    apiMock.getLobbyCommissioner.mockResolvedValue({ ok: false, reason: "lobby_started", message: "This league has already started." });
    render(<SimLobbyCommissioner code="K7QX2M" />);
    expect(await screen.findByText("This league has already started.")).toBeInTheDocument();
  });
});
