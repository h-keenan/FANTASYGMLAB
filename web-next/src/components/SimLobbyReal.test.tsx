import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SimLobbyOptions } from "@/lib/simLobby";
import { realLobby, type RealLobbyRaw, type RealOptions } from "@/lib/simReal";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));

const apiMock = vi.hoisted(() => ({
  getSimLobbyOptions: vi.fn(),
  getRealLeagueOptions: vi.fn(),
  createSimLobby: vi.fn(),
  createRealLeague: vi.fn(),
  getSimLobby: vi.fn(),
  joinSimLobby: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));

import { SimLobbyCreate, SimLobbyDetail } from "./SimLobbyContent";

const simOptions: SimLobbyOptions = {
  ok: true, reason: "", is_premium: true, free_season_used: false, can_create: true, upsell: null, default_week_hours: 48, default_teams: 12,
  team_counts: [8, 12], name_max: 30, team_name_max: 40, week_hours: [{ hours: 48, label: "Standard", season_days: 34 }],
};
const layout = { teams: 12, regular_weeks: 14, playoff_teams: 6, first_playoff_week: 15, last_week: 17, byes: 2, text: "12 teams. Everyone plays NFL weeks 1 to 14.", rules: [{ key: "ties", text: "Ties stand in the standings." }] };
const realOptions = {
  ok: true, reason: "", season: 2027, open: true, why_not: "", is_premium: true, can_create: true, free_season_used: false, upsell: null, first_kickoff_at: null, age_known: false,
  min_age: 13, name_max: 30, team_name_max: 40, default_teams: 12, team_counts: [8, 12], fields: [], defaults: {}, not_available: [], layouts: { "12": { "6": layout }, "8": { "4": layout } },
} as unknown as RealOptions;
const raw = { code: "0K7QX2MPQRS", name: "Sunday", teams: 12, seats_filled: 1, seats_open: 11, real: { season: 2027, layout, status: "filling", first_kickoff_at: null, can_start_until: null, min_age: 13 }, joinable: true } as unknown as RealLobbyRaw;

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.getSimLobbyOptions.mockResolvedValue(simOptions);
});

describe("real NFL league choice", () => {
  it("is not there when the server has real leagues off", async () => {
    apiMock.getRealLeagueOptions.mockRejectedValue({ status: 404 });
    render(<SimLobbyCreate />);
    expect(await screen.findByText("New sim league")).toBeInTheDocument();
    expect(screen.queryByText("Kind of league")).toBeNull();
  });

  it("swaps pace for the NFL season, asks the birth month and year, and creates through the real route", async () => {
    apiMock.getRealLeagueOptions.mockResolvedValue(realOptions);
    apiMock.createRealLeague.mockResolvedValue({ ok: true, reason: "", lobby: realLobby(raw) });
    render(<SimLobbyCreate />);
    fireEvent.click(await screen.findByRole("tab", { name: "Real NFL season" }));
    expect(screen.getByText("New real NFL league")).toBeInTheDocument();
    expect(screen.queryByText("Pace")).toBeNull();
    expect(screen.queryByText("Who can join")).toBeNull();
    expect(screen.getByText("Ties stand in the standings.")).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday" } });
    expect(screen.getByRole("button", { name: "Create league" })).toBeDisabled();
    fireEvent.change(screen.getByTestId("birth-month"), { target: { value: "3" } });
    fireEvent.change(screen.getByTestId("birth-year"), { target: { value: String(new Date().getUTCFullYear() - 30) } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/sim-lobby/0K7QX2MPQRS"));
    expect(apiMock.createRealLeague).toHaveBeenCalledWith(expect.objectContaining({ name: "Sunday", visibility: "invite", week_hours: 0, birth_month: 3 }));
    expect(apiMock.createSimLobby).not.toHaveBeenCalled();
  });
});

describe("real lobby page", () => {
  it("shows the season rules, the AI GM label and the NFL weeks chip to a stranger with the link", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: realLobby(raw) });
    render(<SimLobbyDetail code="0K7QX2MPQRS" />);
    expect(await screen.findByText("Ties stand in the standings.")).toBeInTheDocument();
    expect(screen.getByText("NFL weeks")).toBeInTheDocument();
    expect(screen.getByText(/every AI GM is labelled/)).toBeInTheDocument();
  });

  it("lists who is in right after the invite, before the long rules", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: realLobby({ ...raw, is_member: true, is_host: true, members: [{ team_name: "Host FC", is_you: true, is_host: true }] } as unknown as RealLobbyRaw) });
    render(<SimLobbyDetail code="0K7QX2MPQRS" />);
    const who = await screen.findByText("Who is in");
    const rules = screen.getByTestId("real-rules-card");
    expect(who.compareDocumentPosition(rules) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("asks for the birth month and year after the server says it needs them, then joins with them", async () => {
    apiMock.getSimLobby.mockResolvedValue({ ok: true, reason: "", lobby: realLobby(raw) });
    apiMock.joinSimLobby.mockResolvedValueOnce({ ok: false, reason: "age_needed", message: "Tell us your birth month and year to go on." });
    render(<SimLobbyDetail code="0K7QX2MPQRS" />);
    fireEvent.click(await screen.findByRole("button", { name: "Join league" }));
    expect(await screen.findByTestId("birth-fields")).toBeInTheDocument();
    expect(screen.getByText("Tell us your birth month and year to go on.")).toBeInTheDocument();
    apiMock.joinSimLobby.mockResolvedValueOnce({ ok: true, reason: "", lobby: realLobby({ ...raw, is_member: true } as RealLobbyRaw) });
    fireEvent.change(screen.getByTestId("birth-month"), { target: { value: "3" } });
    fireEvent.change(screen.getByTestId("birth-year"), { target: { value: String(new Date().getUTCFullYear() - 30) } });
    fireEvent.click(screen.getByRole("button", { name: "Join league" }));
    await waitFor(() => expect(apiMock.joinSimLobby).toHaveBeenLastCalledWith("0K7QX2MPQRS", "", undefined, { birth_month: 3, birth_year: new Date().getUTCFullYear() - 30 }));
  });

  it("a friends league create that the server answers with age_needed shows the birth step and sends the answer with the next try", async () => {
    apiMock.getRealLeagueOptions.mockRejectedValue({ status: 404 });
    apiMock.createSimLobby.mockResolvedValueOnce({ ok: false, reason: "age_needed", message: "Tell us your birth month and year to go on." });
    render(<SimLobbyCreate />);
    fireEvent.change(await screen.findByPlaceholderText("Sunday Scaries"), { target: { value: "Sunday" } });
    expect(screen.queryByTestId("birth-fields")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    expect(await screen.findByTestId("birth-fields")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create league" })).toBeDisabled();
    apiMock.createSimLobby.mockResolvedValueOnce({ ok: true, reason: "", lobby: realLobby(raw) });
    fireEvent.change(screen.getByTestId("birth-month"), { target: { value: "3" } });
    fireEvent.change(screen.getByTestId("birth-year"), { target: { value: String(new Date().getUTCFullYear() - 30) } });
    fireEvent.click(screen.getByRole("button", { name: "Create league" }));
    await waitFor(() => expect(apiMock.createSimLobby).toHaveBeenCalledTimes(2));
    expect(apiMock.createSimLobby.mock.calls[1][0]).toEqual(expect.objectContaining({ birth_month: 3 }));
  });
});
