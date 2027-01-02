import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SleeperImportForm } from "./SleeperImportForm";
import { useAuth } from "@/context/AuthContext";
import { ApiError, api } from "@/lib/api";
import { trackFeatureUse } from "@/lib/analytics";

vi.mock("@/context/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("@/lib/analytics", () => ({
  trackFeatureUse: vi.fn(),
  trackUse: vi.fn(),
  trackClientError: vi.fn(),
  errorClassOf: vi.fn(() => "unknown"),
}));

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      lookupSleeperLeagues: vi.fn(),
      linkSleeperUsername: vi.fn(),
      saveLeague: vi.fn(),
    },
  };
});

function openSleeper() {
  fireEvent.click(screen.getByRole("button", { name: /^sleeper/i }));
}

describe("SleeperImportForm", () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({
      session: { user: { id: "user-1" } } as never,
      loading: false,
      signIn: vi.fn(),
      signUp: vi.fn(),
      signInWithOAuth: vi.fn(),
      signInAsGuest: vi.fn(),
      signOut: vi.fn(),
      deleteAccount: vi.fn(),
      upgradeGuestWithEmail: vi.fn(),
      callbackNotice: null,
      isGuest: false,
      resetPassword: vi.fn(),
      recoveryPending: false,
      completeRecovery: vi.fn(),
    });
    vi.mocked(trackFeatureUse).mockClear();
  });

  it("Back and switching platform keep what was typed", () => {
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "gm_fan" } });
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    openSleeper();
    expect(screen.getByRole("textbox")).toHaveValue("gm_fan");
  });

  it("always shows an explanation of what Sleeper is, with a link to sleeper.com", () => {
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();

    // One trust line up front; the longer explanation is one tap away.
    expect(within(screen.getByTestId("connect-step")).getByText(/never ask for your sleeper password/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /about sleeper/i }));
    expect(screen.getByText(/connects to your existing/i)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /create a free one at sleeper\.com/i })[0]).toHaveAttribute(
      "href",
      "https://sleeper.com",
    );
  });

  it("shows a sleeper.com signup CTA when the username genuinely has no Sleeper account", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: false,
      status: "user_not_found",
      username: "nobody",
      leagues: [],
      message: "No Sleeper account matched that username. Check spelling and try again.",
    });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "nobody" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't find a sleeper user named "nobody"/i);
    expect(screen.getByRole("alert")).toHaveTextContent(/not your display name or email/i);
    expect(screen.getByRole("alert")).toHaveTextContent(/don't have a sleeper account/i);
    // The typed username stays filled in, and the sample league is offered.
    expect(screen.getByPlaceholderText("e.g. gridiron_gm")).toHaveValue("nobody");
    expect(screen.getByRole("link", { name: /try a sample league/i })).toHaveAttribute("href", "/sample-league");
  });

  it("explains no_leagues and links the sample league", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: false,
      status: "no_leagues",
      username: "empty",
      leagues: [],
      message: "server text",
    });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "empty" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/no leagues found on sleeper for "empty"/i);
    expect(screen.getByRole("alert")).toHaveTextContent(/this season and last season/i);
    expect(screen.getByRole("link", { name: /try a sample league/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("e.g. gridiron_gm")).toHaveValue("empty");
  });

  it("shows a retry message on a network failure and keeps the username", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockRejectedValue(new ApiError(0, "Could not reach the server."));
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn't reach sleeper or fantasydesk/i);
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText("e.g. gridiron_gm")).toHaveValue("someone");
  });

  it("shows a rate-limit message with a retry (never user-not-found) when Sleeper answers 429", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: false,
      status: "rate_limited",
      username: "someone",
      leagues: [],
      message: "Sleeper is limiting requests right now. Wait a minute and try again.",
    });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/limiting requests/i));
    expect(screen.queryByText(/couldn't find a sleeper user/i)).toBeNull();
    expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });

  it("says a multi-league list may be incomplete when one season failed, and offers Check again", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [
        { league_id: "league-a", name: "League A", season: "2026", total_rosters: 12 },
        { league_id: "league-b", name: "League B", season: "2026", total_rosters: 10 },
      ],
      message: "",
      partial: true,
      partial_message: "Sleeper did not answer for one season, so this list may be missing leagues. Try again to check.",
    });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/may be missing leagues/i));
    fireEvent.click(screen.getByTestId("check-again"));
    await waitFor(() => expect(api.lookupSleeperLeagues).toHaveBeenCalledTimes(2));
  });

  it("explains a Sleeper outage on save instead of saying the league was not found", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [{ league_id: "league-solo", name: "Solo League", season: "2026", total_rosters: 12 }],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: false, reason: "provider_unavailable", cap: 0 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/sleeper is temporarily unreachable/i));
    expect(onLeagueChosen).not.toHaveBeenCalled();
  });

  it("tracks a click on the sample league button", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({ ok: false, status: "user_not_found", username: "x", leagues: [], message: "" });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    const link = await screen.findByRole("link", { name: /try a sample league/i });
    fireEvent.click(link);
    expect(trackFeatureUse).toHaveBeenCalledWith("sample_league_cta_clicked", {
      dedupe: false,
      props: { source_surface: "connect_error" },
    });
  });

  it("skips its own sample button when the page already renders one below", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({ ok: false, status: "user_not_found", username: "x", leagues: [], message: "" });
    render(<SleeperImportForm sampleCtaBelow onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await screen.findByRole("alert");
    expect(screen.queryByRole("link", { name: /try a sample league/i })).toBeNull();
  });

  it("does not show the no-account CTA for an unrelated lookup failure", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: false,
      status: "no_eligible_leagues",
      username: "someone",
      leagues: [],
      message: "No eligible leagues found for that username.",
    });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByRole("alert")).not.toHaveTextContent(/don't have a sleeper account/i);
  });

  // Audit finding, 2026-10-20: this whole flow had zero analytics wiring --
  // the entire League Import funnel step and sleeper_connected had never
  // fired once from web-next. These tests guard the fix.

  it("fires league_import_started on every submit, before the lookup resolves", () => {
    vi.mocked(api.lookupSleeperLeagues).mockReturnValue(new Promise(() => {})); // never resolves
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    expect(trackFeatureUse).toHaveBeenCalledWith("league_import_started", { dedupe: false, props: { provider: "sleeper" } });
  });

  it("fires sleeper_connected on a successful lookup even with zero eligible leagues (identity resolved), and logs no_leagues as a failed connect", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "no_leagues",
      username: "someone",
      leagues: [],
      message: "No eligible leagues found for that username.",
    });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(trackFeatureUse).toHaveBeenCalledWith("sleeper_connected");
    // 2027-01-01: a name with no leagues is a failed connect with reason no_leagues, as in the app (the web used to log nothing).
    expect(trackFeatureUse).toHaveBeenCalledWith("league_import_failed", { dedupe: false, props: { provider: "sleeper", reason: "no_leagues" } });
  });

  it("does not fire sleeper_connected when the lookup itself fails, and fires league_import_failed with the reason instead", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: false,
      status: "user_not_found",
      username: "nobody",
      leagues: [],
      message: "No Sleeper account matched that username.",
    });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "nobody" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(trackFeatureUse).not.toHaveBeenCalledWith("sleeper_connected");
    expect(trackFeatureUse).toHaveBeenCalledWith("league_import_failed", {
      dedupe: false,
      props: { provider: "sleeper", reason: "user_not_found" },
    });
  });

  it("fires league_import_completed with the real leagueId when exactly one eligible league auto-continues", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [{ league_id: "league-solo", name: "Solo League", season: "2026", total_rosters: 12 }],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 3 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(onLeagueChosen).toHaveBeenCalledWith("league-solo", "Solo League"));
    expect(trackFeatureUse).toHaveBeenCalledWith("league_import_completed", { leagueId: "league-solo", props: { provider: "sleeper" } });
  });

  it("a single league saves once: the form stays busy until the route changes, so a second tap cannot save it again", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [{ league_id: "league-solo", name: "Solo League", season: "2026", total_rosters: 12 }],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockClear();
    vi.mocked(api.lookupSleeperLeagues).mockClear();
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 3 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    const connect = screen.getByRole("button", { name: /^continue$/i });
    fireEvent.click(connect);
    await waitFor(() => expect(onLeagueChosen).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /continue/i })).toBeDisabled();
    fireEvent.submit(screen.getByPlaceholderText("e.g. gridiron_gm").closest("form")!);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(api.saveLeague).toHaveBeenCalledTimes(1);
    expect(api.lookupSleeperLeagues).toHaveBeenCalledTimes(1);
  });

  it("fires league_import_completed with the real leagueId when a league is picked from a multi-league list", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [
        { league_id: "league-a", name: "League A", season: "2026", total_rosters: 12 },
        { league_id: "league-b", name: "League B", season: "2026", total_rosters: 10 },
      ],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 3 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByText("League B")).toBeInTheDocument());
    // With several leagues found nothing is ticked: the button waits until one is picked.
    expect(screen.getByRole("checkbox", { name: /League A/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("button", { name: "Pick a league" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /League B/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 league" }));

    await waitFor(() => expect(onLeagueChosen).toHaveBeenCalledWith("league-b", "League B"));
    expect(trackFeatureUse).toHaveBeenCalledWith("league_import_completed", { leagueId: "league-b", props: { provider: "sleeper" } });
    expect(api.saveLeague).toHaveBeenCalledTimes(1);
  });

  it("someone else's leagues: the name can be changed from the list, with what was typed still there and nothing saved", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [
        { league_id: "league-a", name: "League A", season: "2026", total_rosters: 12 },
        { league_id: "league-b", name: "League B", season: "2026", total_rosters: 10 },
      ],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockClear();
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await screen.findByTestId("league-picker");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByPlaceholderText("e.g. gridiron_gm")).toHaveValue("someone");
    expect(screen.queryByTestId("league-picker")).toBeNull();
    expect(api.saveLeague).not.toHaveBeenCalled();
  });

  // Bug report, 2026-10-21: a continuing dynasty league gets a new
  // league_id each season it rolls over on Sleeper, so the SAME league can
  // legitimately appear twice here (once per season) -- users were tapping
  // the wrong year's card. The picker must group by season under a visible
  // header, current season first, not render one flat list.
  it("groups leagues by season with the current season first when the same league appears across years", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [
        { league_id: "league-2025", name: "Dynasty Warriors", season: "2025", total_rosters: 12 },
        { league_id: "league-2026", name: "Dynasty Warriors", season: "2026", total_rosters: 12 },
      ],
      message: "",
    });
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getAllByText("Dynasty Warriors")).toHaveLength(2));
    const seasonHeaders = [screen.getByText("2026 season"), screen.getByText("2025 season")];
    // 2026 header must appear before 2025 header in document order.
    expect(
      seasonHeaders[0].compareDocumentPosition(seasonHeaders[1]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("fires league_import_failed when saving the chosen league throws", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [{ league_id: "league-solo", name: "Solo League", season: "2026", total_rosters: 12 }],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockRejectedValue(new Error("network down"));
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() =>
      expect(trackFeatureUse).toHaveBeenCalledWith("league_import_failed", {
        dedupe: false,
        props: { provider: "sleeper", reason: "exception", error_class: "unknown" },
      }),
    );
  });

  it("shows the Pro upsell and does NOT open the league when a single-league save is refused at_cap", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [{ league_id: "league-solo", name: "Solo League", season: "2026", total_rosters: 12 }],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: false, reason: "at_cap", cap: 1 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByText("Free includes 1 league. Upgrade to add more.")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: /upgrade/i })).toHaveAttribute("href", "/premium");
    expect(onLeagueChosen).not.toHaveBeenCalled();
    expect(trackFeatureUse).not.toHaveBeenCalledWith("league_import_completed", expect.anything());
  });

  it("shows the Pro upsell and does NOT open the league when a picked league is refused at_cap", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [
        { league_id: "league-a", name: "League A", season: "2026", total_rosters: 12 },
        { league_id: "league-b", name: "League B", season: "2026", total_rosters: 10 },
      ],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: false, reason: "at_cap", cap: 1 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByText("League B")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /League A/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add 1 league" }));

    await waitFor(() => expect(screen.getByText("Free includes 1 league. Upgrade to add more.")).toBeInTheDocument());
    expect(onLeagueChosen).not.toHaveBeenCalled();
  });

  it("shows a message and does NOT open the league on league_not_found", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [{ league_id: "league-solo", name: "Solo League", season: "2026", total_rosters: 12 }],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: false, reason: "league_not_found", cap: 0 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();

    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/didn't load just now/i));
    expect(onLeagueChosen).not.toHaveBeenCalled();
  });

  it("connects several checked leagues, opens the first that saved, and still opens it when the cap stops the rest", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [
        { league_id: "league-a", name: "League A", season: "2026", total_rosters: 12 },
        { league_id: "league-b", name: "League B", season: "2026", total_rosters: 10 },
      ],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockResolvedValueOnce({ ok: true, reason: "", cap: 1 }).mockResolvedValueOnce({ ok: false, reason: "at_cap", cap: 1 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /League B/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /League A/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /League B/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add 2 leagues" }));
    // The cap note shows with a Continue to the league that did save.
    await waitFor(() => expect(screen.getByText("Free includes 1 league. Upgrade to add more.")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /continue to league a/i }));
    expect(onLeagueChosen).toHaveBeenCalledWith("league-a", "League A");
  });

  it("says which checked leagues were not saved and why, retries only those, and still opens the saved one", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: [
        { league_id: "league-a", name: "League A", season: "2026", total_rosters: 12 },
        { league_id: "league-b", name: "League B", season: "2026", total_rosters: 10 },
        { league_id: "league-c", name: "League C", season: "2026", total_rosters: 10 },
      ],
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague).mockClear();
    vi.mocked(api.saveLeague)
      .mockResolvedValueOnce({ ok: true, reason: "", cap: 5 })
      .mockResolvedValueOnce({ ok: false, reason: "provider_unavailable", cap: 0 })
      .mockResolvedValueOnce({ ok: true, reason: "", cap: 5 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /League B/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /League A/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /League B/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /League C/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add 3 leagues" }));
    await waitFor(() => expect(screen.getByTestId("partial-save")).toBeInTheDocument());
    expect(screen.getByText("Connected 2 of 3.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/League B was not saved/);
    expect(screen.getByRole("alert")).toHaveTextContent(/temporarily unreachable/i);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/League A|League C/);
    expect(onLeagueChosen).not.toHaveBeenCalled();
    // Try again sends only the one that failed, and a success there opens the first saved league.
    vi.mocked(api.saveLeague).mockClear();
    vi.mocked(api.saveLeague).mockResolvedValueOnce({ ok: true, reason: "", cap: 5 });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(onLeagueChosen).toHaveBeenCalledWith("league-a", "League A"));
    expect(api.saveLeague).toHaveBeenCalledTimes(1);
    expect(api.saveLeague).toHaveBeenCalledWith(expect.objectContaining({ leagueId: "league-b" }));
  });

  it("a second try that hits the plan limit shows the limit and what still failed, not the old list", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({
      ok: true,
      status: "ok",
      username: "someone",
      leagues: ["a", "b", "c"].map((k) => ({ league_id: `league-${k}`, name: `League ${k.toUpperCase()}`, season: "2026", total_rosters: 12 })),
      message: "",
    });
    vi.mocked(api.linkSleeperUsername).mockResolvedValue({ ok: true } as never);
    vi.mocked(api.saveLeague)
      .mockResolvedValueOnce({ ok: true, reason: "", cap: 5 })
      .mockResolvedValueOnce({ ok: false, reason: "provider_unavailable", cap: 0 })
      .mockResolvedValueOnce({ ok: false, reason: "provider_unavailable", cap: 0 })
      .mockResolvedValueOnce({ ok: false, reason: "at_cap", cap: 1 })
      .mockResolvedValueOnce({ ok: false, reason: "provider_unavailable", cap: 0 });
    const onLeagueChosen = vi.fn();
    render(<SleeperImportForm onLeagueChosen={onLeagueChosen} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: /League B/ })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: /League A/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /League B/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /League C/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add 3 leagues" }));
    await waitFor(() => expect(screen.getByText("Connected 1 of 3.")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText("Free includes 1 league. Upgrade to add more.")).toBeInTheDocument());
    expect(screen.queryByTestId("partial-save")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(/League C was not saved/);
    expect(screen.getByRole("alert")).not.toHaveTextContent(/League B/);
    fireEvent.click(screen.getByRole("button", { name: /continue to league a/i }));
    expect(onLeagueChosen).toHaveBeenCalledWith("league-a", "League A");
  });

  it("shows five equal platform tiles, the sample league and the account row on one screen, with no More ways collapse", async () => {
    render(<SleeperImportForm onLeagueChosen={vi.fn()} accountSlot={<p>account form</p>} />);
    expect(screen.queryByRole("button", { name: /more ways to connect/i })).toBeNull();
    for (const name of [/^Sleeper/, /^Yahoo/, /^ESPN/, /^Fleaflicker/, /^MFL/]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByTestId("platform-badge-sleeper")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /try a sample league/i })).toHaveAttribute("href", "/sample-league");
    expect(screen.getByText(/never ask for your sleeper password/i)).toBeInTheDocument();
    expect(screen.queryByText("account form")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /sign in or create an account/i }));
    expect(screen.getByText("account form")).toBeInTheDocument();
  });

  it("shows only the tapped platform's step and Back returns to the tiles", async () => {
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: /^ESPN/ }));
    expect(screen.getByLabelText(/espn league id/i)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("e.g. gridiron_gm")).toBeNull();
    expect(screen.queryByRole("link", { name: /try a sample league/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: /^Sleeper/ })).toBeInTheDocument();
  });

  it("shows a skeleton, not a Loading line, while the leagues are being looked up", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockReturnValue(new Promise(() => {}));
    render(<SleeperImportForm onLeagueChosen={vi.fn()} />);
    openSleeper();
    fireEvent.change(screen.getByPlaceholderText("e.g. gridiron_gm"), { target: { value: "someone" } });
    fireEvent.click(screen.getByRole("button", { name: /^continue$/i }));
    expect(await screen.findByTestId("connect-skeleton")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/loading/i);
  });

  describe("onboarding variant", () => {
    it("opens on Sleeper with the five platform tiles, the username field and one main button naming the platform", () => {
      render(<SleeperImportForm variant="onboarding" submitLabel="Connect Sleeper" onLeagueChosen={vi.fn()} />);
      const tiles = within(screen.getByTestId("connect-platform-tiles")).getAllByRole("button");
      expect(tiles).toHaveLength(5);
      expect(screen.getByRole("button", { name: /^sleeper/i })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("textbox", { name: /sleeper username/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Connect Sleeper" })).toBeInTheDocument();
    });

    it("picking another platform shows that platform's own step and keeps the typed Sleeper name", () => {
      render(<SleeperImportForm variant="onboarding" submitLabel="Connect Sleeper" onLeagueChosen={vi.fn()} />);
      fireEvent.change(screen.getByRole("textbox", { name: /sleeper username/i }), { target: { value: "gm_fan" } });
      fireEvent.click(screen.getByRole("button", { name: /^espn/i }));
      expect(screen.getByRole("button", { name: /^espn/i })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("button", { name: /^sleeper/i })).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(screen.getByRole("button", { name: /^sleeper/i }));
      expect(screen.getByRole("textbox", { name: /sleeper username/i })).toHaveValue("gm_fan");
    });
  });
});
