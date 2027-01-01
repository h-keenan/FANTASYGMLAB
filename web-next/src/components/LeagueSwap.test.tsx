import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SleeperImportForm } from "./SleeperImportForm";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { leagueSlots } from "@/lib/leagueSlots";
import { useLeagueSlots } from "@/lib/useLeagueSlots";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/useLeagueSlots", () => ({ useLeagueSlots: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn(), trackClientError: vi.fn(), errorClassOf: vi.fn(() => "unknown") }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, lookupSleeperLeagues: vi.fn(), linkSleeperUsername: vi.fn(), saveLeague: vi.fn() } };
});

const LEAGUES = [
  { league_id: "10", name: "The War Room", season: "2026", total_rosters: 10 },
  { league_id: "11", name: "Revivalry", season: "2026", total_rosters: 12 },
];

async function openPicker(onChosen = vi.fn()) {
  render(<SleeperImportForm onLeagueChosen={onChosen} />);
  fireEvent.click(screen.getByRole("button", { name: /^sleeper/i }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "harryhard" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByTestId("league-picker");
  return onChosen;
}

describe("Add a league when every spot is used", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "u" } }, signInAsGuest: vi.fn() } as never);
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({ ok: true, status: "ok", username: "harryhard", leagues: LEAGUES } as never);
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({} as never);
    vi.mocked(api.saveLeague).mockReset();
    vi.mocked(useLeagueSlots).mockReturnValue({
      slots: leagueSlots({ cap: 1, isPro: false, rows: [{ league_id: "1", league_name: "Stinkus", archived: true }] }),
      reload: vi.fn(),
    });
  });

  it("says the spot is used, names the archived league, ticks nothing and offers no Connect button", async () => {
    await openPicker();
    expect(screen.getByText("Free includes 1 league, and it is in use")).toBeInTheDocument();
    expect(screen.getAllByText(/Stinkus \(archived\)/).length).toBeGreaterThan(0);
    expect(screen.getByText("Pick 1")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /The War Room/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByTestId("connect-selected")).toBeNull();
    expect(screen.getByRole("link", { name: "Upgrade" })).toBeInTheDocument();
  });

  it("a second pick moves the choice instead of adding one", async () => {
    await openPicker();
    fireEvent.click(screen.getByRole("radio", { name: /The War Room/ }));
    fireEvent.click(screen.getByRole("radio", { name: /Revivalry/ }));
    expect(screen.getByRole("radio", { name: /Revivalry/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: /The War Room/ })).toHaveAttribute("aria-checked", "false");
  });

  it("asks once naming both leagues, then swaps in one save call", async () => {
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 1 });
    const onChosen = await openPicker();
    fireEvent.click(screen.getByRole("radio", { name: /The War Room/ }));
    fireEvent.click(screen.getByRole("button", { name: "Replace Stinkus (archived)" }));
    expect(screen.getByText("Replace Stinkus with The War Room?")).toBeInTheDocument();
    expect(screen.getByText("Stinkus is removed from your account, you can add it again later.")).toBeInTheDocument();
    expect(api.saveLeague).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    await waitFor(() => expect(onChosen).toHaveBeenCalledWith("10", "The War Room"));
    expect(api.saveLeague).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.saveLeague).mock.calls[0][0]).toMatchObject({ leagueId: "10", replaceLeagueId: "1" });
  });

  it("says the old league is still there when the swap fails", async () => {
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: false, reason: "replace_failed", cap: 1 });
    const onChosen = await openPicker();
    fireEvent.click(screen.getByRole("radio", { name: /The War Room/ }));
    fireEvent.click(screen.getByRole("button", { name: "Replace Stinkus (archived)" }));
    fireEvent.click(screen.getByRole("button", { name: "Replace" }));
    expect(await screen.findByText(/Stinkus is still on your account/)).toBeInTheDocument();
    expect(onChosen).not.toHaveBeenCalled();
  });

  it("claims nothing when the plan or count cannot be read", async () => {
    vi.mocked(useLeagueSlots).mockReturnValue({ slots: { kind: "unknown" }, reload: vi.fn() });
    await openPicker();
    expect(screen.queryByTestId("league-replace-panel")).toBeNull();
    expect(screen.queryByText("Pick 1")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: /The War Room/ }));
    expect(screen.getByTestId("connect-selected")).toBeInTheDocument();
  });

  it("a league already saved is re-added with the normal button, no swap", async () => {
    vi.mocked(useLeagueSlots).mockReturnValue({
      slots: leagueSlots({ cap: 1, isPro: false, rows: [{ league_id: "10", league_name: "The War Room", archived: false }] }),
      reload: vi.fn(),
    });
    await openPicker();
    fireEvent.click(screen.getByRole("radio", { name: /The War Room/ }));
    expect(screen.getByTestId("connect-selected")).toBeInTheDocument();
  });
});
