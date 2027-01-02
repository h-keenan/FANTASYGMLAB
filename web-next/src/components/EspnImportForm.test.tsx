import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SleeperImportForm } from "./SleeperImportForm";
import { useAuth } from "@/context/AuthContext";
import { trackUse } from "@/lib/analytics";
import { api, type EspnLeaguePreviewResponse } from "@/lib/api";

vi.mock("@/context/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({
  trackFeatureUse: vi.fn(),
  trackUse: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      previewEspnLeague: vi.fn(),
      previewImportedLeague: vi.fn(),
      getEspnCredentialStatus: vi.fn().mockResolvedValue({ ok: true, available: true, saved: false }),
      saveEspnCredentials: vi.fn(),
      deleteEspnCredentials: vi.fn(),
      saveLeague: vi.fn(),
    },
  };
});

const PREVIEW: EspnLeaguePreviewResponse = {
  ok: true,
  reason: "",
  message: "",
  league: { league_key: "espn:42654852:2026", espn_league_id: "42654852", season: "2026", name: "FFLR Test League", team_count: 2 },
  teams: [
    { roster_id: "1", team_name: "Austin Astronauts", owner_name: "K5cents", player_count: 16, matched_player_count: 13 },
    { roster_id: "2", team_name: "Boston Buzzards", owner_name: "K5cents", player_count: 16, matched_player_count: 15 },
  ],
  diagnostics: {
    teams_found: 2,
    total_espn_players_seen: 32,
    canonical_matched_count: 28,
    unmatched_count: 4,
    matched_rate: 0.875,
    unmatched_examples: [],
  },
  features: [
    { feature: "My Team", status: "available", note: "" },
    { feature: "Waivers", status: "not_available", note: "Not available for ESPN leagues." },
  ],
};

function openEspn() {
  render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
  fireEvent.click(screen.getByRole("button", { name: /^ESPN/ }));
}

const onLeagueChosen = vi.fn();

describe("ESPN import in the Connect League flow", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({
      session: { user: { id: "user-1" } } as never,
      signInAsGuest: vi.fn(),
    } as unknown as ReturnType<typeof useAuth>);
    vi.mocked(api.previewEspnLeague).mockReset();
    vi.mocked(api.saveLeague).mockReset();
    onLeagueChosen.mockReset();
  });

  it("starts on the platform tiles and opens the ESPN step, which asks for no private-league cookies", () => {
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    expect(screen.queryByPlaceholderText("e.g. gridiron_gm")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^ESPN/ }));
    expect(screen.getByLabelText(/espn league id/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/swid|espn_s2/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /about espn/i }));
    expect(screen.getByText(/private league: we'll ask you to connect your espn login/i)).toBeInTheDocument();
  });

  it("has one Back that goes one step back (season to ID, then to the platforms), and Continue moves forward", () => {
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "123" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getAllByRole("button", { name: "Back" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /cancel|change league id/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByLabelText(/espn league id/i)).toHaveValue("123");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("connect-tiles")).toBeVisible();
  });

  it("rejects a non-numeric league id without calling the API", () => {
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "my league" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/leagueId=/);
    expect(api.previewEspnLeague).not.toHaveBeenCalled();
  });

  it("previews, requires a team pick, and saves the ESPN league with that team", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue(PREVIEW);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 1 });
    openEspn();

    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "42654852" } });

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByText("FFLR Test League")).toBeInTheDocument());
    expect(screen.getByText(/28 of 32 rostered players matched/i)).toBeInTheDocument();
    expect(screen.getByText(/not available for espn leagues:/i).parentElement).toHaveTextContent("Waivers");

    const save = screen.getByRole("button", { name: /^add league$/i });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /boston buzzards/i }));
    fireEvent.click(save);

    await waitFor(() => expect(onLeagueChosen).toHaveBeenCalledWith("espn:42654852:2026", "FFLR Test League"));
    expect(api.saveLeague).toHaveBeenCalledWith({
      leagueId: "espn:42654852:2026",
      leagueName: "FFLR Test League",
      rosterId: "2",
      makeDefault: true,
    });
  });

  it("saves once however fast the button is tapped", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValueOnce(PREVIEW);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 1 });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "42654852" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByText("FFLR Test League")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("radio", { name: /boston buzzards/i }));
    const save = screen.getByRole("button", { name: /^add league$/i });
    fireEvent.click(save);
    fireEvent.click(save);
    await waitFor(() => expect(onLeagueChosen).toHaveBeenCalledTimes(1));
    expect(api.saveLeague).toHaveBeenCalledTimes(1);
  });

  it("imports an MFL league through the shared form, listing players left unmatched", async () => {
    vi.mocked(api.previewImportedLeague).mockResolvedValue({
      ...PREVIEW,
      platform: "mfl",
      league: { league_key: "mfl:10015:2025", external_league_id: "10015", season: "2025", name: "Dynasty Pioneer", team_count: 2 },
      diagnostics: {
        teams_found: 2,
        total_players_seen: 10,
        canonical_matched_count: 9,
        unmatched_count: 1,
        matched_rate: 0.9,
        unmapped_players: [{ name: "Zzyzx Unmappable", position: "WR", team: "", fantasy_team: "Austin Astronauts", reason: "no_unique_match" }],
      },
    });
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 1 });
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    fireEvent.click(screen.getByRole("button", { name: /^MFL/ }));
    fireEvent.change(screen.getByLabelText(/mfl league id/i), { target: { value: "10015" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByText("Dynasty Pioneer")).toBeInTheDocument());
    expect(api.previewImportedLeague).toHaveBeenCalledWith("mfl", "10015", null); // no season picked: the server tries the likely ones
    expect(screen.getByText(/9 of 10 rostered players matched/i)).toBeInTheDocument();
    expect(screen.getByText(/zzyzx unmappable \(WR\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /boston buzzards/i }));
    fireEvent.click(screen.getByRole("button", { name: /^add league$/i }));
    await waitFor(() => expect(onLeagueChosen).toHaveBeenCalledWith("mfl:10015:2025", "Dynasty Pioneer"));
  });

  it("shows the private-league explanation the API returns", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue({
      ok: false,
      reason: "private_league",
      message: "This ESPN league is private, or the league ID is wrong.",
    });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/private/i));
    expect(api.saveLeague).not.toHaveBeenCalled();
  });

  it("shows the friendly ESPN setting hint, a Try again button and emits espn_private", async () => {
    vi.mocked(trackUse).mockClear();
    vi.mocked(api.previewEspnLeague).mockResolvedValue({ ok: false, reason: "private_league", message: "x" });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "99887766" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    // The private-league card leads with what works on a phone; the setting hint lives in its steps, one tap below.
    await waitFor(() => expect(screen.getByTestId("private-league-steps")).toHaveTextContent(/Make League Viewable to Public/));
    expect(trackUse).toHaveBeenCalledWith("league_import", "failed", { props: { result: "espn_private" } });
    expect(JSON.stringify(vi.mocked(trackUse).mock.calls)).not.toContain("99887766");

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(api.previewEspnLeague).toHaveBeenCalledTimes(2));
  });

  it("does not show the private hint or Try again for a wrong id or an outage", async () => {
    vi.mocked(trackUse).mockClear();
    vi.mocked(api.previewEspnLeague).mockResolvedValueOnce({ ok: false, reason: "league_not_found", message: "Not found." });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Not found."));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(trackUse).toHaveBeenLastCalledWith("league_import", "failed", { props: { result: "espn_not_found" } });

    vi.mocked(api.previewEspnLeague).mockResolvedValueOnce({ ok: false, reason: "espn_unavailable", message: "Down." });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(trackUse).toHaveBeenLastCalledWith("league_import", "failed", { props: { result: "espn_error" } }));
  });

  it("shows the Pro upsell and does NOT open the league when the save is refused at_cap", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue(PREVIEW);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: false, reason: "at_cap", cap: 1 });
    openEspn();

    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "42654852" } });

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByText("FFLR Test League")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("radio", { name: /boston buzzards/i }));
    fireEvent.click(screen.getByRole("button", { name: /^add league$/i }));

    await waitFor(() => expect(screen.getByText("Free includes 1 league. Upgrade to add more.")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: /upgrade/i })).toHaveAttribute("href", "/premium");
    expect(onLeagueChosen).not.toHaveBeenCalled();
  });

  it("shows the mapped message and does NOT open the league on mapping_too_low", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue(PREVIEW);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: false, reason: "mapping_too_low", cap: 0 });
    openEspn();

    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "42654852" } });

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByText("FFLR Test League")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("radio", { name: /boston buzzards/i }));
    fireEvent.click(screen.getByRole("button", { name: /^add league$/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/too few of this league/i));
    expect(onLeagueChosen).not.toHaveBeenCalled();
  });

  it("offers the ESPN login form for a private league when the server can store one, then retries", async () => {
    vi.mocked(api.previewEspnLeague)
      .mockResolvedValueOnce({ ok: false, reason: "private_league", message: "x", can_connect: true })
      .mockResolvedValueOnce(PREVIEW);
    vi.mocked(api.saveEspnCredentials).mockResolvedValue({ ok: true, saved: true });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "42654852" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByText(/connect your espn login to read it/i)).toBeInTheDocument());
    expect(screen.queryByText("How to find espn_s2 and SWID")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /how the espn login works/i }));
    expect(screen.getByText("How to find espn_s2 and SWID")).toBeInTheDocument();
    expect(screen.getByText(/never shown back/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("espn_s2"), { target: { value: "AEB" + "x".repeat(60) } });
    fireEvent.change(screen.getByLabelText("SWID"), { target: { value: "{12345678-1234-1234-1234-123456789ABC}" } });
    fireEvent.click(screen.getByRole("button", { name: /test on my league and connect/i }));

    await waitFor(() => expect(screen.getByText("FFLR Test League")).toBeInTheDocument());
    expect(api.saveEspnCredentials).toHaveBeenCalledWith({
      espnS2: "AEB" + "x".repeat(60),
      swid: "{12345678-1234-1234-1234-123456789ABC}",
      leagueId: "42654852",
      season: undefined,
    });
    expect(api.previewEspnLeague).toHaveBeenCalledTimes(2);
  });

  it("shows the server's message and stays on the login form when ESPN rejects the login", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue({ ok: false, reason: "private_league", message: "x", can_connect: true });
    vi.mocked(api.saveEspnCredentials).mockResolvedValue({ ok: false, reason: "espn_login_rejected", message: "ESPN didn't accept your saved login." });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => screen.getByLabelText("espn_s2"));
    fireEvent.change(screen.getByLabelText("espn_s2"), { target: { value: "abc" } });
    fireEvent.change(screen.getByLabelText("SWID"), { target: { value: "{x}" } });
    fireEvent.click(screen.getByRole("button", { name: /test on my league and connect/i }));
    // The private-league card is itself an alert now, so the login form's own message is read inside its steps.
    await waitFor(() => expect(within(screen.getByTestId("private-league-steps")).getByRole("alert")).toHaveTextContent(/didn't accept/i));
    expect(api.previewEspnLeague).toHaveBeenCalledTimes(1);
  });

  it("a saved login ESPN refuses opens the login form for fresh values, and never says it is connected", async () => {
    vi.mocked(api.getEspnCredentialStatus).mockResolvedValueOnce({ ok: true, available: true, saved: true });
    vi.mocked(api.previewEspnLeague).mockResolvedValue({ ok: false, reason: "espn_login_rejected", message: "x", can_connect: true });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText(/espn login connected/i);
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    expect(await screen.findByText(/didn't accept your saved login\. Paste fresh values/i)).toBeInTheDocument();
    expect(screen.getByLabelText("espn_s2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("ESPN didn't accept your saved login.")).toBeInTheDocument();
    expect(screen.queryByText(/espn login connected/i)).toBeNull();
  });

  it("shows a saved ESPN login and removes it", async () => {
    vi.mocked(api.getEspnCredentialStatus).mockResolvedValueOnce({ ok: true, available: true, saved: true });
    vi.mocked(api.deleteEspnCredentials).mockResolvedValue({ ok: true, saved: false });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(screen.getByText(/espn login connected/i)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(api.deleteEspnCredentials).not.toHaveBeenCalled(); // asks first, in place
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText(/espn login connected/i)).toBeNull());
    expect(api.deleteEspnCredentials).toHaveBeenCalled();
  });

  it("leads a private ESPN league with a sample league and Sleeper, steps collapsed one tap below, and keeps Try again", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue({ ok: false, reason: "private_league", message: "x" });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    const card = await screen.findByTestId("private-league-help");
    expect(within(card).getByText("This league is private")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: /try a sample league/i })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Use Sleeper instead" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1); // the form's own button, in place of Continue
    expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
    // The existing technical steps are all still there, collapsed.
    const steps = within(card).getByTestId("private-league-steps");
    expect(steps).not.toHaveAttribute("open");
    expect(within(steps).getByTestId("espn-private-help")).toBeInTheDocument();
    expect(card.textContent).not.toMatch(/\u2014/);
  });

  it("Use Sleeper instead opens the Sleeper step", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue({ ok: false, reason: "private_league", message: "x" });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    fireEvent.click(await screen.findByTestId("use-sleeper-instead"));
    expect(screen.getByLabelText(/sleeper username/i)).toBeVisible();
  });

  it("keeps the ESPN login form one tap below the same card when the server can store a login", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue({ ok: false, reason: "private_league", message: "x", can_connect: true });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    const card = await screen.findByTestId("private-league-help");
    expect(within(card).getByRole("link", { name: /try a sample league/i })).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Use Sleeper instead" })).toBeInTheDocument();
    const steps = within(card).getByTestId("private-league-steps");
    expect(steps).not.toHaveAttribute("open");
    expect(within(steps).getByLabelText("espn_s2")).toBeInTheDocument();
  });

  it("gives a private Fleaflicker or MFL league the same card with the server's own words in the steps", async () => {
    vi.mocked(api.previewImportedLeague).mockResolvedValue({ ok: false, reason: "private_league", message: "This Fleaflicker league isn't viewable to the public, so FantasyDesk can't read it." });
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    fireEvent.click(screen.getByRole("button", { name: /fleaflicker/i }));
    fireEvent.change(screen.getByLabelText(/fleaflicker league id/i), { target: { value: "206154" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    const card = await screen.findByTestId("private-league-help");
    expect(within(card).getByRole("button", { name: "Use Sleeper instead" })).toBeInTheDocument();
    expect(within(card).getByTestId("private-league-steps")).toHaveTextContent(/isn't viewable to the public/);
  });

  it("does not show the private-league card for a wrong id", async () => {
    vi.mocked(api.previewEspnLeague).mockResolvedValue({ ok: false, reason: "league_not_found", message: "Not found." });
    openEspn();
    fireEvent.change(screen.getByLabelText(/espn league id/i), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Not found."));
    expect(screen.queryByTestId("private-league-help")).toBeNull();
  });
});
