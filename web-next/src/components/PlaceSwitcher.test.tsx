import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ShellHeader } from "./ShellHeader";
import { AppHeader } from "./AppHeader";
import { api } from "@/lib/api";
import { resetHeaderChips } from "@/lib/headerContext";
import { HEADER_SPORTS } from "@/lib/headerContext.model";
import { publishHomeOffers } from "@/lib/simSignals";
import { resetPlaceMemory, rememberPage } from "@/lib/placeMemoryStore";
import { resetSwitcherSources } from "@/lib/useSwitcherSources";
import { supabase } from "@/lib/supabase";

/** The header button and the switcher, per place: a real league, All your leagues, the Fantasy Sim home and a shared Sim league. */

const nav = vi.hoisted(() => ({ pathname: "/dashboard/L1", params: { leagueId: "L1" } as { leagueId?: string }, search: "name=Corner%20Booth", push: vi.fn(), signedIn: true }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useParams: () => nav.params,
  useSearchParams: () => new URLSearchParams(nav.search),
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
}));
vi.mock("@/lib/useShellNav", () => ({ useShellNav: () => ({ enabled: true, barVisible: true }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: nav.signedIn ? { user: { id: "u1" } } : null, loading: false, signOut: vi.fn() }) }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/context/ValuationLensContext", async () => {
  const actual = await vi.importActual<typeof import("@/context/ValuationLensContext")>("@/context/ValuationLensContext");
  return { ...actual, useValuationLens: () => ({ lens: "Dynasty", setLens: vi.fn() }) };
});

type Row = { league_id: string; league_name: string | null; sport?: string | null };
function saved(rows: Row[], error: unknown = null) {
  vi.mocked(supabase.from).mockReturnValue({ select: vi.fn().mockResolvedValue({ data: rows, error }) } as never);
}
const summary = (id: string, over: Record<string, unknown> = {}) => ({ id, name: "Sunday Crew", ranked: false, status: "playing", teams: 8, season_days: 17, cadence_hours: 24, people: 8, ai_seats: 0, seats_open: 0, opens_at: null, starts_at: null, game_time_utc: "01:00", is_member: true, team_name: null, name_hidden: false, day: 6, next_due_at: null, kind: "friends", week_label: "Week 6", ...over });
const solo = (id: string, status = "in_season") => ({ id, seed: 7, engine_version: "1", settings: { teams: 12, regular_weeks: 14, mode: "dynasty" }, status, current_week: 9, difficulty: "normal", grade_letter: null, event_count: 1, created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-02T00:00:00Z" });

function simReads(leagues: unknown[] | "fail" = [summary("S1")], games: unknown[] | "fail" = [solo("G1", "drafting")]) {
  vi.spyOn(api, "listMyLeagues").mockImplementation(() => (leagues === "fail" ? Promise.reject(new Error("down")) : Promise.resolve({ ok: true, leagues } as never)));
  vi.spyOn(api, "listSimGames").mockImplementation(() => (games === "fail" ? Promise.reject(new Error("down")) : Promise.resolve({ ok: true, games } as never)));
}

function go(pathname: string, search = "", params: { leagueId?: string } = {}) {
  nav.pathname = pathname;
  nav.search = search;
  nav.params = params;
}

beforeEach(() => {
  go("/dashboard/L1", "name=Corner%20Booth", { leagueId: "L1" });
  nav.push.mockReset();
  nav.signedIn = true;
  resetHeaderChips();
  resetPlaceMemory();
  resetSwitcherSources();
  publishHomeOffers({});
  window.localStorage.clear();
  saved([{ league_id: "L1", league_name: "Corner Booth" }, { league_id: "L2", league_name: "Office League" }]);
  vi.spyOn(api, "getFriendOptions").mockResolvedValue({ ok: false, reason: "friend_leagues_unavailable" } as never);
  vi.spyOn(api, "getMyFriendLeagues").mockResolvedValue({ ok: false, reason: "friend_leagues_unavailable" } as never);
  simReads();
});
afterEach(() => vi.restoreAllMocks());

const button = () => screen.getByTestId("league-identity");
const rows = () => screen.getAllByTestId("place-row");
const simSide = () => fireEvent.click(screen.getByRole("radio", { name: /^Fantasy Sim/ }));
const rowFor = (name: RegExp) => rows().find((r) => name.test(r.textContent ?? "")) as HTMLElement;

describe("the header button, per place", () => {
  it("a real league: crest, name and the lens under it", async () => {
    render(<ShellHeader actions={null} />);
    expect(button()).toHaveTextContent("Corner Booth");
    expect(button()).toHaveTextContent("Dynasty");
    expect(button()).toHaveTextContent("Football");
    expect(button()).toHaveAttribute("aria-label", "Corner Booth, Football, Dynasty. Switch league or game");
    expect(screen.getByTestId("product-tile-football")).toBeInTheDocument();
    await waitFor(() => expect(supabase.from).toHaveBeenCalled());
  });

  it("outside any league it says Your leagues", () => {
    go("/leagues");
    render(<ShellHeader actions={null} />);
    expect(button()).toHaveTextContent("Your leagues");
    expect(button()).toHaveTextContent("Football");
    expect(screen.getByTestId("product-tile-football")).toBeInTheDocument();
  });

  it("the Fantasy Sim home says Fantasy Sim, with the page under it", () => {
    go("/gm-game");
    render(<ShellHeader actions={null} />);
    expect(button()).toHaveTextContent("Fantasy Sim");
    expect(button()).toHaveTextContent("Home");
    expect(screen.getByTestId("product-tile-sim")).toBeInTheDocument();
  });

  it("a shared Sim league shows its own name and 'Fantasy Sim · Friends'", async () => {
    go("/sim-leagues/S1/lineup");
    render(<ShellHeader actions={null} />);
    await waitFor(() => expect(button()).toHaveTextContent("Sunday Crew"));
    expect(button()).toHaveTextContent("Fantasy Sim · Friends");
    expect(button()).toHaveAttribute("aria-label", "Sunday Crew, Fantasy Sim, friends. Switch league or game");
    expect(screen.getByTestId("product-tile-sim")).toBeInTheDocument();
  });

  it("a detail page keeps its title and gets the crest alone, which opens the same switcher", async () => {
    go("/gm-plan/L1", "name=Corner%20Booth", { leagueId: "L1" });
    render(<ShellHeader actions={null} />);
    expect(screen.queryByTestId("league-identity")).toBeNull();
    fireEvent.click(screen.getByTestId("place-button-compact"));
    expect(await screen.findByRole("dialog", { name: "Menu" })).toBeInTheDocument();
  });
});

describe("the switcher", () => {
  it("the product cards: exactly Football and Fantasy Sim, one choice, arrow keys move it, Daily named only when it is on", async () => {
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await screen.findByRole("dialog", { name: "Menu" });
    const group = screen.getByRole("radiogroup", { name: "Product" });
    const cards = within(group).getAllByRole("radio");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveAttribute("aria-label", "Football, Your real leagues");
    expect(cards[1]).toHaveAttribute("aria-label", "Fantasy Sim, Friends and solo");
    expect(cards[0]).toHaveAttribute("aria-checked", "true");
    expect(cards[0]).toHaveAttribute("tabindex", "0");
    expect(cards[1]).toHaveAttribute("tabindex", "-1");
    fireEvent.keyDown(cards[0], { key: "ArrowRight" });
    expect(cards[1]).toHaveAttribute("aria-checked", "true");
    expect(cards[0]).toHaveAttribute("aria-checked", "false");
    fireEvent.keyDown(cards[1], { key: "ArrowLeft" });
    expect(cards[0]).toHaveAttribute("aria-checked", "true");
  });

  it("is one menu with two sides: FantasyDesk (your leagues) and Fantasy Sim, a check where you are", async () => {
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await screen.findByRole("dialog", { name: "Menu" });
    // It opens on the side you are in.
    expect(screen.getByRole("radio", { name: /^Football/ })).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rows()[0]).toHaveTextContent("Corner Booth");
    expect(rows()[1]).toHaveTextContent("Office League");
    expect(rows()[2]).toHaveTextContent("All your leagues");
    expect(rows().filter((r) => r.querySelector("[data-icon='check']"))).toEqual([rowFor(/Corner Booth/)]);
    expect(rowFor(/Corner Booth/)).toHaveAttribute("aria-label", expect.stringContaining("you are here"));
    expect(screen.getByRole("link", { name: /Add a league/ })).toHaveAttribute("href", "/connect-league");
    expect(screen.getByRole("link", { name: /Try the sample league/ })).toHaveAttribute("href", "/sample-league");
    // The real league's value view control is kept.
    expect(screen.getByRole("tablist", { name: "Value view" })).toBeInTheDocument();
    // The other side: Play, then your Sim leagues and unfinished solo games.
    simSide();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rows()[0]).toHaveTextContent("Fantasy Sim home");
    expect(rows()[1]).toHaveTextContent("Sunday Crew");
    expect(rows()[1]).toHaveTextContent("Friends, week 6");
    expect(rows()[2]).toHaveTextContent("Dynasty · 12 teams");
    expect(screen.getByRole("link", { name: "Start or join a league" })).toHaveAttribute("href", "/sim-leagues");
    expect(screen.queryByRole("tablist", { name: "Value view" })).toBeNull();
  });

  it("inside a real league the menu has that league's page grid, the across-leagues grid and Getting started", async () => {
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    const inLeague = await screen.findByRole("navigation", { name: "In Corner Booth" });
    expect(within(inLeague).getAllByTestId("menu-grid-cell").map((c) => c.getAttribute("aria-label"))).toEqual(["Today", "My Team", "Matchup", "Waivers", "Trade Hub", "Players", "League Rankings", "Draft", "GM Plan", "Games", "Commissioner"]);
    expect(within(inLeague).getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
    expect(within(screen.getByRole("navigation", { name: "Across your leagues" })).getAllByTestId("menu-grid-cell")).toHaveLength(5);
    expect(screen.getByRole("navigation", { name: "Getting started" })).toBeInTheDocument();
    expect(within(screen.getByTestId("menu-foot")).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account");
  });

  it("outside a league there is no page grid of dead icons", async () => {
    go("/leagues");
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await screen.findByRole("navigation", { name: "Across your leagues" });
    expect(screen.queryByRole("navigation", { name: /^In / })).toBeNull();
  });

  it("a dot marks what needs you: a draft pick, and trade offers the Sim home already read", async () => {
    publishHomeOffers({ S1: 2 });
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await screen.findByRole("dialog", { name: "Menu" });
    simSide();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(within(rowFor(/Sunday Crew/)).getByTestId("place-dot")).toBeInTheDocument();
    expect(within(rowFor(/Dynasty · 12 teams/)).getByTestId("place-dot")).toBeInTheDocument();
    expect(rowFor(/Sunday Crew/)).toHaveAttribute("aria-label", expect.stringContaining("needs you"));
    expect(screen.getAllByTestId("place-dot")).toHaveLength(2);
    // No read per league: two list reads and nothing else.
    expect(api.listMyLeagues).toHaveBeenCalledTimes(1);
    expect(api.listSimGames).toHaveBeenCalledTimes(1);
  });

  it("the Sim home is checked when you are on it, and All your leagues when you are on Your leagues", async () => {
    go("/gm-game");
    const first = render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    // On the Sim home it opens on the Fantasy Sim side.
    await waitFor(() => expect(rows().length).toBeGreaterThan(2));
    expect(screen.getByRole("radio", { name: /^Fantasy Sim/ })).toHaveAttribute("aria-checked", "true");
    expect(rows().filter((r) => r.querySelector("[data-icon='check']"))).toEqual([rowFor(/Fantasy Sim home/)]);
    first.unmount();
    resetSwitcherSources();
    go("/leagues");
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await waitFor(() => expect(rows().length).toBeGreaterThan(2));
    expect(rows().filter((r) => r.querySelector("[data-icon='check']"))).toEqual([rowFor(/All your leagues/)]);
    // Value view belongs to a real league only.
    expect(screen.queryByRole("tablist", { name: "Value view" })).toBeNull();
  });

  it("if the Fantasy Sim reads fail, real leagues still work and the Sim side says so with Try again", async () => {
    simReads("fail", "fail");
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await waitFor(() => expect(api.listSimGames).toHaveBeenCalled());
    await waitFor(() => expect(rows().map((r) => r.textContent).join("|")).toMatch(/Office League/));
    expect(screen.queryByTestId("league-switcher-error")).toBeNull();
    simSide();
    expect(await screen.findByTestId("sim-switcher-error")).toHaveTextContent("Your Fantasy Sim leagues didn't load");
    expect(rows().map((r) => r.textContent).join("|")).not.toMatch(/Sunday Crew|Dynasty · 12/);
    expect(rowFor(/Fantasy Sim home/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Football/ }));
    fireEvent.click(rowFor(/Office League/));
    expect(nav.push).toHaveBeenCalledWith("/dashboard/L2?name=Office%20League");
  });

  it("loading and Try again for the real leagues are kept", async () => {
    saved([], { message: "boom" });
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    expect(await screen.findByTestId("league-switcher-error")).toHaveTextContent("Your leagues didn't load");
    // Real leagues failing leaves the Fantasy Sim side usable.
    simSide();
    expect(await screen.findByRole("button", { name: /Fantasy Sim home/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /^Football/ }));
    saved([{ league_id: "L1", league_name: "Corner Booth" }, { league_id: "L2", league_name: "Office League" }]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByTestId("league-switcher-error")).toBeNull());
    await waitFor(() => expect(rowFor(/Office League/)).toBeInTheDocument());
  });

  it("search shows from 6 leagues", async () => {
    saved(Array.from({ length: 7 }, (_, i) => ({ league_id: `X${i}`, league_name: i === 3 ? "Gridiron Gurus" : `League ${i}` })));
    go("/leagues");
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    const search = await screen.findByRole("searchbox", { name: "Search leagues" });
    fireEvent.change(search, { target: { value: "grid" } });
    await waitFor(() => expect(rows().map((r) => r.textContent).join("|")).not.toMatch(/League 0/));
    expect(rowFor(/Gridiron Gurus/)).toBeInTheDocument();
    expect(rowFor(/All your leagues/)).toBeInTheDocument();
  });

  it("with one sport nothing about sports is visible", async () => {
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await waitFor(() => expect(rows().length).toBeGreaterThan(2));
    expect(screen.queryByRole("tablist", { name: "Sport" })).toBeNull();
    expect(screen.queryByTestId("sport-switcher")).toBeNull();
  });

  it("with a second sport the sport row shows on top, Football chosen, and choosing the other hides Fantasy Sim", async () => {
    HEADER_SPORTS.push({ id: "fixture", label: "Fixture", hasData: true, hasLens: false, identitySubline: () => null, staticChips: () => [] });
    try {
      saved([{ league_id: "L1", league_name: "Corner Booth" }, { league_id: "L9", league_name: "Other Game", sport: "fixture" }]);
      render(<ShellHeader actions={null} />);
      fireEvent.click(button());
      const sports = await screen.findByRole("tablist", { name: "Sport" });
      expect(within(sports).getByRole("tab", { name: "Football" })).toHaveAttribute("aria-selected", "true");
      await waitFor(() => expect(rows().length).toBeGreaterThan(1));
      expect(rows().map((r) => r.textContent).join("|")).not.toMatch(/Other Game/);
      fireEvent.click(within(sports).getByRole("tab", { name: "Fixture" }));
      await waitFor(() => expect(rows().map((r) => r.textContent).join("|")).toMatch(/Other Game/));
      // Choosing the other sport hides its Fantasy Sim leagues (the Sim side itself stays reachable).
      simSide();
      expect(rows().map((r) => r.textContent).join("|")).not.toMatch(/Sunday Crew/);
    } finally {
      HEADER_SPORTS.pop();
    }
  });
});

describe("switching and Back", () => {
  it("opening and closing the switcher never changes the page", async () => {
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await screen.findByRole("dialog", { name: "Menu" });
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Menu" }), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull());
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("choosing the place you are in closes it and goes nowhere", async () => {
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await waitFor(() => expect(rows().length).toBeGreaterThan(2));
    fireEvent.click(rowFor(/Corner Booth/));
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("switching is one push (one step back), to the page last seen in that place", async () => {
    rememberPage({ kind: "league", leagueId: "L2", leagueName: "Office League" }, "/waivers/L2?name=Office%20League");
    rememberPage({ kind: "simHome", page: "leagues" }, "/sim-leagues");
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await waitFor(() => expect(rows().length).toBeGreaterThan(2));
    fireEvent.click(rowFor(/Office League/));
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith("/waivers/L2?name=Office%20League");
  });

  it("a place never visited opens at its home: All your leagues, the Sim home, a Sim league, a solo game", async () => {
    const opened: string[] = [];
    for (const [label, expected] of [[/All your leagues/, "/leagues"], [/Fantasy Sim home/, "/gm-game"], [/Sunday Crew/, "/sim-leagues/S1"], [/Dynasty · 12 teams/, "/gm-game?game=G1"]] as const) {
      nav.push.mockReset();
      resetSwitcherSources();
      const view = render(<ShellHeader actions={null} />);
      fireEvent.click(button());
      await waitFor(() => expect(rows().length).toBeGreaterThan(2));
      if (!/All your leagues/.test(String(label))) {
        simSide();
        await waitFor(() => expect(rows().length).toBeGreaterThan(2));
      }
      fireEvent.click(rowFor(label));
      opened.push(nav.push.mock.calls[0]?.[0]);
      expect(nav.push).toHaveBeenCalledTimes(1);
      expect(nav.push).toHaveBeenCalledWith(expected);
      view.unmount();
    }
    expect(opened).toHaveLength(4);
  });

  it("a remembered page that no longer applies falls back to the place's home", async () => {
    rememberPage({ kind: "simLeague", id: "S1", section: "home" }, "/sim-leagues/S9/trades");
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await screen.findByRole("dialog", { name: "Menu" });
    simSide();
    await waitFor(() => expect(rows().length).toBeGreaterThan(2));
    fireEvent.click(rowFor(/Sunday Crew/));
    expect(nav.push).toHaveBeenCalledWith("/sim-leagues/S1");
  });
});

describe("computers: the same button at the start of the top bar, opening a menu below it", () => {
  it("is the first thing in the bar, opens as a menu (not a sheet), and Escape or an outside click closes it without touching the page", async () => {
    render(<AppHeader />);
    const control = screen.getAllByTestId("wide-place-control")[0] as HTMLElement;
    const bar = control.parentElement as HTMLElement;
    expect(bar.firstElementChild).toBe(control);
    fireEvent.click(within(control).getByTestId("league-identity"));
    const menu = await screen.findByTestId("place-popover");
    expect(menu).toHaveAttribute("role", "dialog");
    expect(screen.queryByRole("dialog", { name: "Menu" })).toBeNull();
    await waitFor(() => expect(within(menu).getAllByTestId("place-row").length).toBeGreaterThan(2));
    // The side menu already lists every page here, so the menu leaves the page grids out.
    expect(within(menu).queryByRole("navigation", { name: "Across your leagues" })).toBeNull();
    expect(within(menu).queryByRole("navigation", { name: /^In / })).toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("place-popover")).toBeNull());
    fireEvent.click(within(control).getByTestId("league-identity"));
    await screen.findByTestId("place-popover");
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(screen.queryByTestId("place-popover")).toBeNull());
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("switching from the menu is one push to the place's remembered page", async () => {
    rememberPage({ kind: "simHome", page: "leagues" }, "/sim-leagues");
    render(<AppHeader />);
    const control = screen.getAllByTestId("wide-place-control")[0] as HTMLElement;
    fireEvent.click(within(control).getByTestId("league-identity"));
    const menu = await screen.findByTestId("place-popover");
    await waitFor(() => expect(within(menu).getAllByTestId("place-row").length).toBeGreaterThan(2));
    fireEvent.click(within(menu).getByRole("radio", { name: /^Fantasy Sim/ }));
    fireEvent.click(within(menu).getAllByTestId("place-row").find((r) => /Fantasy Sim home/.test(r.textContent ?? "")) as HTMLElement);
    expect(nav.push).toHaveBeenCalledTimes(1);
    expect(nav.push).toHaveBeenCalledWith("/sim-leagues");
  });
});

describe("the switcher rows, record and place", () => {
  const snapshot = (rows: Record<string, { wins: number | null; losses: number | null; ties?: number | null; power_rank: number | null }>) =>
    JSON.stringify({
      index: { ok: true, is_premium: true, saved_leagues: Object.keys(rows).map((league_id) => ({ league_id, league_name: league_id })) },
      rows: Object.fromEntries(Object.entries(rows).map(([id, league]) => [id, { at: Date.now(), data: { ok: true, is_premium: true, lens: "Dynasty", failed_league: null, upsell: null, league: { league_id: id, ties: 0, power_rank_tied: false, ...league } } }])),
    });

  it("shows record and place from the Your leagues snapshot on this device, and keeps the old line for a league it has no row for", async () => {
    window.localStorage.setItem("fd:portfolio:v1:u1:Dynasty", snapshot({ L1: { wins: 7, losses: 3, power_rank: 2 } }));
    const fetched = vi.spyOn(globalThis, "fetch");
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rowFor(/Corner Booth/)).toHaveTextContent("7-3, roster power #2");
    expect(rowFor(/Office League/)).not.toHaveTextContent("roster power");
    // Reading the snapshot is not a network call.
    expect(fetched).not.toHaveBeenCalled();
  });

  it("without a snapshot the rows read exactly as before", async () => {
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(rowFor(/Corner Booth/)).not.toHaveTextContent("roster power");
    expect(rowFor(/Corner Booth/)).not.toHaveTextContent("7-3");
  });
});

describe("the foot and the Pro marker follow the plan", () => {
  it("Free sees See Pro and the gold Pro marker on paid pages", async () => {
    vi.spyOn(api, "getMe").mockResolvedValue({ ok: true, user: { id: "u1", entitlement: "free", profile_status: "ok" } } as never);
    render(<ShellHeader actions={null} />);
    fireEvent.click(button());
    const foot = await screen.findByTestId("menu-foot");
    expect(await within(foot).findByRole("link", { name: "See Pro" })).toHaveAttribute("href", "/premium");
    expect(within(screen.getByRole("navigation", { name: "In Corner Booth" })).getByRole("link", { name: "Commissioner, Pro" })).toBeInTheDocument();
  });
});

describe("switching back and forth", () => {
  const header = () => <ShellHeader actions={null} />;
  const openMenu = () => fireEvent.click(button());

  it("shows only the place you are in, however fast you switch, and after Back", async () => {
    const view = render(header());
    const visit = (pathname: string, search = "", params: { leagueId?: string } = {}) => {
      go(pathname, search, params);
      view.rerender(header());
    };
    visit("/dashboard/L2", "name=Office%20League", { leagueId: "L2" });
    visit("/sim-leagues/S1");
    visit("/dashboard/L2", "name=Office%20League", { leagueId: "L2" });
    visit("/sim-leagues/S1");
    await waitFor(() => expect(button()).toHaveTextContent("Sunday Crew"));
    expect(button()).toHaveTextContent("Fantasy Sim");
    expect(button()).not.toHaveTextContent(/Office League|Corner Booth|Football/);
    // Back: the address is the real league again.
    visit("/dashboard/L2", "name=Office%20League", { leagueId: "L2" });
    expect(button()).toHaveTextContent("Office League");
    expect(button()).toHaveTextContent("Football");
    expect(button()).not.toHaveTextContent(/Sunday Crew|Fantasy Sim/);
  });

  it("a reload opens the menu on the side the address is in", async () => {
    go("/sim-leagues/S1/lineup");
    const first = render(header());
    openMenu();
    expect(await screen.findByRole("radio", { name: /^Fantasy Sim/ })).toBeChecked();
    first.unmount();
    resetSwitcherSources();
    render(header());
    openMenu();
    expect(await screen.findByRole("radio", { name: /^Fantasy Sim/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^Football/ })).not.toBeChecked();
  });

  it("search is in the menu on both sides", async () => {
    const heard = vi.fn();
    window.addEventListener("fd:open-search", heard);
    render(header());
    openMenu();
    simSide();
    fireEvent.click(await screen.findByTestId("menu-search"));
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener("fd:open-search", heard);
  });

  it("with no Sim leagues yet, the menu says so and leads to hosting or joining", async () => {
    simReads([], []);
    render(header());
    openMenu();
    simSide();
    fireEvent.click(await screen.findByText("No Sim leagues yet"));
    expect(nav.push).toHaveBeenCalledWith("/sim-leagues");
    expect(screen.queryByText("Create or join")).toBeNull();
  });
});
