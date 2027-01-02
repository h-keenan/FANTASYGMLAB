import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HeroConnectPlaceholder, HeroUsernameForm } from "@/components/LandingHeroCard";
import { SleeperImportForm } from "@/components/SleeperImportForm";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { trackFeatureUse, trackUse } from "@/lib/analytics";
import { CONNECT_CHECKING_LABEL, CONNECT_CHECKING_SLOW_LABEL, CONNECT_CHECKING_SLOW_MS } from "@/lib/connectChecking";
import { CONNECT_USERNAME_HELP } from "@/lib/connectFlow";
import { focusLandingField, LANDING_USERNAME_ID } from "@/lib/landingHeroField";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn(), trackUse: vi.fn(), trackClientError: vi.fn(), errorClassOf: vi.fn(() => "unknown") }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, lookupSleeperLeagues: vi.fn(), linkSleeperUsername: vi.fn(), saveLeague: vi.fn() } };
});

const signInAsGuest = vi.fn(async () => ({ error: null }));

function signedOut() {
  vi.mocked(useAuth).mockReturnValue({ session: null, loading: false, signInAsGuest, isGuest: false } as unknown as ReturnType<typeof useAuth>);
}
const field = () => screen.getByLabelText("Sleeper username") as HTMLInputElement;
const uses = () => vi.mocked(trackUse).mock.calls.map((c) => [c[1], c[2]?.props]);

beforeEach(() => {
  vi.mocked(trackUse).mockClear();
  vi.mocked(trackFeatureUse).mockClear();
  signedOut();
});
afterEach(() => vi.useRealTimers());

describe("the front page connect card (server-rendered stage)", () => {
  it("has a real label, the help line under the field, the button and the free line", () => {
    render(<HeroConnectPlaceholder />);
    const input = field();
    expect(input).toHaveAttribute("id", LANDING_USERNAME_ID);
    expect(input).toHaveAttribute("autocapitalize", "none");
    expect(input).toHaveAttribute("autocorrect", "off");
    expect(input).toHaveAttribute("autocomplete", "off");
    expect(input.getAttribute("aria-describedby")).toContain("landing-username-help");
    expect(screen.getByText(CONNECT_USERNAME_HELP)).toBeVisible();
    expect(screen.getByRole("button", { name: "Show me my team" })).toBeInTheDocument();
    expect(screen.getByText("Free. No account or password needed.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "See it with your own league" })).toBeInTheDocument();
  });

  it("has the other platforms, the honest note, the practice and sample routes and a way to sign in", () => {
    render(<HeroConnectPlaceholder />);
    const links = screen.getByTestId("landing-platform-status");
    expect(links).toHaveTextContent("Use ESPN, Yahoo, MFL or Fleaflicker instead");
    expect(links).toHaveTextContent(/Sleeper gets every page\. The others get your roster, matchup and trade grader for now\./);
    expect(screen.getByTestId("practice-season-link")).toHaveAttribute("href", "/gm-game?quickstart=1");
    expect(screen.getByTestId("sample-league-link")).toHaveAttribute("href", "/sample-league");
    expect(within(links).getByText("Sign in or create an account")).toBeInTheDocument();
  });

  it("uses no em dash and no emoji", () => {
    const { container } = render(<HeroConnectPlaceholder />);
    expect(container.textContent).not.toMatch(/—|\p{Extended_Pictographic}/u);
  });

  it("a name typed before the form is ready is carried into the real form, with the cursor kept", () => {
    const first = render(<HeroConnectPlaceholder />);
    const input = field();
    input.focus();
    fireEvent.change(input, { target: { value: "gm_fan" } });
    // The next stage renders while the old one is still on the page (as React does when it swaps them).
    const second = render(<HeroUsernameForm value={undefined} />, { container: document.body.appendChild(document.createElement("div")) });
    const next = second.container.querySelector("input") as HTMLInputElement;
    expect(next.value).toBe("gm_fan");
    expect(document.activeElement).toBe(next);
    first.unmount();
    second.unmount();
  });

  it("a link or the sticky button can put the cursor in the field", () => {
    render(<HeroConnectPlaceholder />);
    focusLandingField();
    expect(document.activeElement).toBe(field());
  });
});

describe("the hero form (SleeperImportForm variant hero)", () => {
  it("shows the card itself, not five tiles, and sends a name through the same lookup", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({ ok: true, status: "ok", username: "gm_fan", leagues: [{ league_id: "L1", name: "Otters", season: "2026", total_rosters: 12 }] } as never);
    vi.mocked(api.linkSleeperUsername).mockResolvedValue(undefined as never);
    vi.mocked(api.saveLeague).mockResolvedValue({ ok: true, reason: "", cap: 0 } as never);
    const chosen = vi.fn();
    render(<SleeperImportForm variant="hero" onLeagueChosen={chosen} />);
    expect(screen.queryByTestId("connect-tiles")).toBeNull();
    fireEvent.change(field(), { target: { value: "  gm_fan " } });
    fireEvent.click(screen.getByRole("button", { name: "Show me my team" }));
    await vi.waitFor(() => expect(chosen).toHaveBeenCalledWith("L1", "Otters"));
    expect(signInAsGuest).toHaveBeenCalled();
    expect(api.lookupSleeperLeagues).toHaveBeenCalledWith("gm_fan");
    // Measured with fixed tokens only: where it was used, and how many leagues were found. Never the name.
    expect(uses()).toContainEqual(["cta_clicked", { source_surface: "hero" }]);
    expect(uses()).toContainEqual(["leagues_found", { result: "1", provider: "sleeper" }]);
    expect(JSON.stringify(vi.mocked(trackUse).mock.calls)).not.toContain("gm_fan");
    expect(JSON.stringify(vi.mocked(trackFeatureUse).mock.calls)).not.toContain("gm_fan");
  });

  it("says Checking Sleeper at once, and after six seconds that it is slow, in a polite status region", async () => {
    vi.useFakeTimers();
    let answer: (value: unknown) => void = () => undefined;
    vi.mocked(api.lookupSleeperLeagues).mockReturnValue(new Promise((resolve) => (answer = resolve)) as never);
    render(<SleeperImportForm variant="hero" onLeagueChosen={vi.fn()} />);
    const status = screen.getByTestId("connect-status");
    expect(status).toHaveAttribute("role", "status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toBeEmptyDOMElement();
    fireEvent.change(field(), { target: { value: "gm_fan" } });
    fireEvent.click(screen.getByRole("button", { name: "Show me my team" }));
    await act(async () => undefined);
    expect(status).toHaveTextContent(CONNECT_CHECKING_LABEL);
    expect(status).not.toHaveTextContent(CONNECT_CHECKING_SLOW_LABEL);
    await act(async () => {
      vi.advanceTimersByTime(CONNECT_CHECKING_SLOW_MS);
    });
    expect(status).toHaveTextContent(CONNECT_CHECKING_SLOW_LABEL);
    await act(async () => {
      answer({ ok: false, status: "user_not_found", username: "gm_fan", leagues: [], message: "" });
    });
    expect(status).toBeEmptyDOMElement();
  });

  it("a wrong username shows its error and recovery in the card, keeps the name, and is announced", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({ ok: false, status: "user_not_found", username: "nobody", leagues: [], message: "" } as never);
    render(<SleeperImportForm variant="hero" onLeagueChosen={vi.fn()} />);
    fireEvent.change(field(), { target: { value: "nobody" } });
    fireEvent.click(screen.getByRole("button", { name: "Show me my team" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/couldn't find a sleeper user named "nobody"/i);
    expect(within(screen.getByTestId("landing-connect-card")).getByRole("alert")).toBe(alert);
    expect(field()).toHaveValue("nobody");
    expect(field()).toHaveAttribute("aria-invalid", "true");
    expect(field().getAttribute("aria-describedby")).toContain(alert.id);
  });

  it("a name with no leagues is logged as a failed connect with reason no_leagues, and counted as 0 leagues", async () => {
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({ ok: true, status: "no_leagues", username: "empty", leagues: [] } as never);
    render(<SleeperImportForm variant="hero" onLeagueChosen={vi.fn()} />);
    fireEvent.change(field(), { target: { value: "empty" } });
    fireEvent.click(screen.getByRole("button", { name: "Show me my team" }));
    await screen.findByRole("alert");
    expect(trackFeatureUse).toHaveBeenCalledWith("league_import_failed", { dedupe: false, props: { provider: "sleeper", reason: "no_leagues" } });
    expect(uses()).toContainEqual(["leagues_found", { result: "0", provider: "sleeper" }]);
  });

  it("several leagues show the picker in the card, with Back to the field and the typed name kept", async () => {
    const leagues = ["A", "B", "C", "D"].map((n, i) => ({ league_id: `L${i}`, name: `League ${n}`, season: "2026", total_rosters: 12 }));
    vi.mocked(api.lookupSleeperLeagues).mockResolvedValue({ ok: true, status: "ok", username: "gm_fan", leagues } as never);
    render(<SleeperImportForm variant="hero" onLeagueChosen={vi.fn()} />);
    fireEvent.change(field(), { target: { value: "gm_fan" } });
    fireEvent.click(screen.getByRole("button", { name: "Show me my team" }));
    expect(await screen.findByTestId("league-picker")).toHaveTextContent("Found 4 leagues for gm_fan");
    expect(uses()).toContainEqual(["leagues_found", { result: "4_plus", provider: "sleeper" }]);
    expect(screen.queryByTestId("landing-platform-status")).toBeNull();
    fireEvent.click(within(screen.getByTestId("league-picker")).getByRole("button", { name: "Back" }));
    expect(field()).toHaveValue("gm_fan");
    expect(screen.getByTestId("landing-platform-status")).toBeInTheDocument();
  });

  it("each other platform opens its own step in the same place, Back returns to the field, and the pick is counted with its provider", () => {
    render(<SleeperImportForm variant="hero" onLeagueChosen={vi.fn()} />);
    fireEvent.change(field(), { target: { value: "gm_fan" } });
    fireEvent.click(screen.getByTestId("hero-platform-espn"));
    expect(screen.getByText("ESPN league ID")).toBeVisible();
    expect(screen.getByTestId("landing-connect-card")).not.toBeVisible();
    expect(uses()).toEqual(
      expect.arrayContaining([
        ["cta_clicked", { source_surface: "platform_link" }],
        ["platform_selected", { provider: "espn" }],
      ]),
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Back" })[0]);
    expect(screen.getByTestId("landing-connect-card")).toBeVisible();
    expect(field()).toHaveValue("gm_fan");
  });

  it("asks for the log in pop-up from the account link", () => {
    const signIn = vi.fn();
    render(<SleeperImportForm variant="hero" onLeagueChosen={vi.fn()} onSignInClick={signIn} />);
    fireEvent.click(screen.getByRole("button", { name: "Sign in or create an account" }));
    expect(signIn).toHaveBeenCalled();
  });
});
