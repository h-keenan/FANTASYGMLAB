import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LeagueSettingsCard } from "./LeagueSettingsCard";
import { LeagueSettingsList, useLeagueSettingsCheck } from "./LeagueSettingsList";
import { SleeperImportForm } from "./SleeperImportForm";
import { useAuth } from "@/context/AuthContext";
import { api, type EspnLeaguePreviewResponse } from "@/lib/api";
import type { SettingsCheck } from "@/lib/leagueSettingsCheck";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/context/ValuationLensContext", () => ({ useValuationLens: () => ({ lens: "Dynasty", lensReady: true, redetect: vi.fn() }) }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn(), trackClientError: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      previewImportedLeague: vi.fn(),
      getEspnCredentialStatus: vi.fn().mockResolvedValue({ ok: true, available: true, saved: false }),
      saveLeague: vi.fn(),
      getLeagueSettingsCheck: vi.fn(),
      saveLeagueSettingsCheck: vi.fn(),
    },
  };
});

const check: SettingsCheck = {
  ok: true,
  league_id: "L1",
  platform_label: "MFL",
  ask: true,
  needs: ["league_type", "two_qbs"],
  rows: [
    { key: "league_type", label: "League type", question: "What kind of league is it?", value: "dynasty", value_label: "Dynasty", source: "guess", source_text: "Our guess", help: null,
      options: [{ value: "season", label: "One season" }, { value: "keeper", label: "Keeper" }, { value: "dynasty", label: "Dynasty" }] },
    { key: "two_qbs", label: "Quarterbacks", question: "Can you start two QBs?", value: false, value_label: "1", source: "guess", source_text: "Our guess", help: null,
      options: [{ value: false, label: "No" }, { value: true, label: "Yes" }] },
    { key: "teams", label: "Teams", value: 12, value_label: "12", source: "read", source_text: "Read from MFL", options: null, help: null },
  ],
};

const PREVIEW: EspnLeaguePreviewResponse = {
  ok: true,
  reason: "",
  message: "",
  platform: "mfl",
  platform_label: "MFL",
  league: { league_key: "mfl:1:2026", external_league_id: "1", season: "2026", name: "Sample League", team_count: 12 },
  teams: [{ roster_id: "1", team_name: "Team One", owner_name: "Owner", player_count: 10, matched_player_count: 10 }],
  features: [{ feature: "Waivers", status: "not_available", note: "MFL has no waiver feed yet." }],
  settings_check: { ...check, league_id: undefined },
};

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "u1" } }, signInAsGuest: vi.fn() } as unknown as ReturnType<typeof useAuth>);
  vi.mocked(api.saveLeague).mockReset();
  vi.mocked(api.previewImportedLeague).mockReset();
  vi.mocked(api.getLeagueSettingsCheck).mockReset();
  vi.mocked(api.saveLeagueSettingsCheck).mockReset();
});

async function reachTeamStep() {
  vi.mocked(api.previewImportedLeague).mockResolvedValue(PREVIEW);
  vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 1 });
  render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /^MFL/ }));
  fireEvent.change(screen.getByLabelText(/mfl league id/i), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.click(screen.getByRole("button", { name: /find my mfl league/i }));
  await waitFor(() => expect(screen.getByText("Sample League")).toBeInTheDocument());
}

describe("import step questions", () => {
  it("asks only after the team is picked, and needs every answer for the main button", async () => {
    await reachTeamStep();
    expect(screen.queryByText("Two things to check")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /team one/i }));
    expect(screen.getByText("Two things to check")).toBeInTheDocument();
    expect(screen.getByText("MFL did not tell us these. They change player values and trade advice.")).toBeInTheDocument();
    expect(screen.getByText("Read from MFL: 12 teams")).toBeInTheDocument();
    // A guess is never preselected.
    expect(screen.getByTestId("import-settings-check").querySelectorAll('[aria-checked="true"]')).toHaveLength(0);
    const add = screen.getByRole("button", { name: "Add this league" });
    expect(add).toBeDisabled();
    fireEvent.click(within2("What kind of league is it?", "Keeper"));
    fireEvent.click(within2("Can you start two QBs?", "Yes"));
    expect(add).toBeEnabled();
    fireEvent.click(add);
    await waitFor(() => expect(api.saveLeague).toHaveBeenCalled());
    expect(vi.mocked(api.saveLeague).mock.calls[0][0]).toMatchObject({ settingsAnswers: { league_type: "keeper", two_qbs: true } });
  });

  it("adds the league with only the answers given when the person is not sure", async () => {
    await reachTeamStep();
    fireEvent.click(screen.getByRole("radio", { name: /team one/i }));
    fireEvent.click(within2("What kind of league is it?", "Dynasty"));
    fireEvent.click(screen.getByRole("button", { name: "I'm not sure, use your best guess" }));
    await waitFor(() => expect(api.saveLeague).toHaveBeenCalled());
    expect(vi.mocked(api.saveLeague).mock.calls[0][0].settingsAnswers).toEqual({ league_type: "dynasty" });
  });

  it("shows the server's per-feature note", async () => {
    await reachTeamStep();
    expect(screen.getByTestId("feature-notes")).toHaveTextContent("Waivers: MFL has no waiver feed yet.");
  });

  it("asks nothing when an older server sends no check", async () => {
    vi.mocked(api.previewImportedLeague).mockResolvedValue({ ...PREVIEW, settings_check: undefined });
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 1 });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^MFL/ }));
    fireEvent.change(screen.getByLabelText(/mfl league id/i), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: /find my mfl league/i }));
    await waitFor(() => expect(screen.getByText("Sample League")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("radio", { name: /team one/i }));
    expect(screen.queryByTestId("import-settings-check")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add this league" }));
    await waitFor(() => expect(api.saveLeague).toHaveBeenCalled());
    expect(vi.mocked(api.saveLeague).mock.calls[0][0].settingsAnswers).toBeUndefined();
  });
});

/** The segment named `label` inside the question group named `question`. */
function within2(question: string, label: string): HTMLElement {
  const group = screen.getByRole("radiogroup", { name: question });
  return Array.from(group.querySelectorAll<HTMLElement>('[role="radio"]')).find((el) => el.textContent === label) as HTMLElement;
}

describe("Today card", () => {
  it("saves answers, then closes", async () => {
    vi.mocked(api.saveLeagueSettingsCheck).mockResolvedValue({ ...check, ask: false });
    const onSaved = vi.fn();
    const onDone = vi.fn();
    render(<LeagueSettingsCard leagueId="L1" check={check} onSaved={onSaved} onDone={onDone} />);
    expect(screen.getByText("Check your league settings")).toBeInTheDocument();
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    fireEvent.click(within2("What kind of league is it?", "Keeper"));
    fireEvent.click(within2("Can you start two QBs?", "No"));
    fireEvent.click(save);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(api.saveLeagueSettingsCheck).toHaveBeenCalledWith("L1", { answers: { league_type: "keeper", two_qbs: false } });
    expect(onSaved).toHaveBeenCalled();
  });

  it("Not now sends later and does not refresh anything", async () => {
    vi.mocked(api.saveLeagueSettingsCheck).mockResolvedValue({ ...check, ask: false });
    const onSaved = vi.fn();
    const onDone = vi.fn();
    render(<LeagueSettingsCard leagueId="L1" check={check} onSaved={onSaved} onDone={onDone} />);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(api.saveLeagueSettingsCheck).toHaveBeenCalledWith("L1", { answers: {}, later: true });
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("keeps the answers when saving fails and offers Try again", async () => {
    vi.mocked(api.saveLeagueSettingsCheck).mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ ...check, ask: false });
    const onDone = vi.fn();
    render(<LeagueSettingsCard leagueId="L1" check={check} onSaved={vi.fn()} onDone={onDone} />);
    fireEvent.click(within2("What kind of league is it?", "Keeper"));
    fireEvent.click(within2("Can you start two QBs?", "No"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const retry = await screen.findByTestId("league-settings-card-failed-retry");
    expect(within2("What kind of league is it?", "Keeper")).toHaveAttribute("aria-checked", "true");
    fireEvent.click(retry);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
  });
});

function Harness() {
  const read = useLeagueSettingsCheck("L1");
  return <LeagueSettingsList leagueId="L1" read={read} />;
}

describe("League settings list", () => {
  it("shows rows with where each came from, and changes one through the picker", async () => {
    vi.mocked(api.getLeagueSettingsCheck).mockResolvedValue(check);
    vi.mocked(api.saveLeagueSettingsCheck).mockResolvedValue({
      ...check,
      rows: [{ ...check.rows[0], value: "keeper", value_label: "Keeper", source: "you", source_text: "You chose this" }, ...check.rows.slice(1)],
    });
    render(<Harness />);
    expect(await screen.findByText("League type")).toBeInTheDocument();
    expect(screen.getByText("Changes apply only to your account. Player values and advice update right away.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Change/ })).toHaveLength(2); // teams is read only
    fireEvent.click(screen.getByRole("button", { name: /Change League type/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "Keeper" }));
    await waitFor(() => expect(api.saveLeagueSettingsCheck).toHaveBeenCalledWith("L1", { answers: { league_type: "keeper" } }));
    expect(await screen.findByText("You chose this")).toBeInTheDocument();
    // Now the picker also offers the way back.
    fireEvent.click(screen.getByRole("button", { name: /Change League type/ }));
    expect(await screen.findByRole("radio", { name: "Use our guess" })).toBeInTheDocument();
  });

  it("renders nothing for an older server", async () => {
    vi.mocked(api.getLeagueSettingsCheck).mockResolvedValue(null);
    const { container } = render(<Harness />);
    await waitFor(() => expect(api.getLeagueSettingsCheck).toHaveBeenCalled());
    await waitFor(() => expect(container.querySelector('[data-testid="league-settings-list"]')).toBeNull());
    expect(screen.queryByText("League type")).toBeNull();
  });

  it("says so plainly and offers Try again when the read fails", async () => {
    vi.mocked(api.getLeagueSettingsCheck).mockRejectedValue(new Error("boom"));
    render(<Harness />);
    expect(await screen.findByRole("button", { name: /try again/i })).toBeInTheDocument();
  });
});
