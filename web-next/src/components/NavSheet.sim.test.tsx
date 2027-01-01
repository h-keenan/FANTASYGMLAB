import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DesktopSidebar } from "./DesktopSidebar";
import { NavSheet } from "./NavSheet";
import { useAuth } from "@/context/AuthContext";
import { NAV_SHEET_NO_LEAGUE_NOTE } from "@/lib/navSheet";
import { resetSimSwitchesForTests } from "@/lib/useSimSwitches";

const at = vi.hoisted(() => ({ path: "/gm-game", params: {} as Record<string, string>, search: "" }));
const flags = vi.hoisted(() => ({ daily: false, gauntlet: false, chat: false }));
vi.mock("@/context/PlayerQuickViewContext", () => ({ usePlayerQuickView: () => ({ openPlayer: vi.fn(), closePlayer: vi.fn() }) }));
vi.mock("@/context/ValuationLensContext", () => ({ useValuationLens: () => ({ lens: "Non-Dynasty", setLens: vi.fn(), lensReady: true }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => at.path,
  useParams: () => at.params,
  useSearchParams: () => new URLSearchParams(at.search),
}));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      searchLeaguePlayers: vi.fn(),
      getDaily: async () => (flags.daily ? { ok: true, day: "2027-01-04", you: { status: "none" } } : { ok: false, reason: "unavailable" }),
      getGauntlet: async () => (flags.gauntlet ? { ok: true, state: "none", rules: {} } : { ok: false, reason: "unavailable" }),
      getLeagueHome: async () => ({ ok: true, ...(flags.chat ? { chat: { available: true } } : {}) }),
    },
  };
});

const SIM_LEAGUE_BASE = ["Fantasy Sim home", "League home", "Team", "Players", "Trades", "League standings"];

function go(path: string, params: Record<string, string> = {}, search = "") {
  at.path = path;
  at.params = params;
  at.search = search;
}
const groupTitles = () => within(screen.getByTestId("nav-sheet-menu")).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const rowsOf = (title: string) => within(screen.getByRole("region", { name: title })).getAllByTestId("nav-sheet-row").map((r) => r.querySelector("span.text-sm")?.textContent);

beforeEach(() => {
  vi.mocked(useAuth).mockReturnValue({ session: { user: { id: "u1", app_metadata: {} } } as never } as never);
  flags.daily = flags.gauntlet = flags.chat = false;
  resetSimSwitchesForTests();
  go("/gm-game");
});

describe("the phone sheet inside the Fantasy Sim", () => {
  it("leads with the Sim's own group, then General, Getting started and Account, with no real-league groups and no open-a-league note", () => {
    render(<NavSheet open onClose={() => {}} leagueId={null} leagueName="" />);
    expect(groupTitles()).toEqual(["Fantasy Sim", "General", "Getting started", "Account"]);
    expect(screen.queryByText(NAV_SHEET_NO_LEAGUE_NOTE)).toBeNull();
    expect(rowsOf("Fantasy Sim")).toEqual(["Fantasy Sim home", "Leagues"]);
    // Its own home row is not listed a second time under General.
    expect(within(screen.getByRole("region", { name: "General" })).queryByText("Fantasy Sim")).toBeNull();
  });

  it("lists Daily Season and The Gauntlet only once the server says they are on, and never says Ranked", async () => {
    flags.daily = flags.gauntlet = true;
    render(<NavSheet open onClose={() => {}} leagueId={null} leagueName="" />);
    await waitFor(() => expect(rowsOf("Fantasy Sim")).toEqual(["Fantasy Sim home", "Leagues", "Daily Season", "The Gauntlet"]));
    expect(screen.getByTestId("nav-sheet-menu").textContent).not.toMatch(/Ranked/);
  });

  it("a shared Sim league: its pages including League standings, Chat only when chat is on", async () => {
    go("/sim-leagues/abc", { id: "abc" });
    const { unmount } = render(<NavSheet open onClose={() => {}} leagueId={null} leagueName="" />);
    expect(groupTitles()).toEqual(["Fantasy Sim", "General", "Getting started", "Account"]);
    expect(rowsOf("Fantasy Sim")).toEqual(SIM_LEAGUE_BASE);
    expect(screen.getByRole("link", { name: /League standings/ })).toHaveAttribute("href", "/sim-leagues/abc/league");
    unmount();
    flags.chat = true;
    resetSimSwitchesForTests();
    render(<NavSheet open onClose={() => {}} leagueId={null} leagueName="" />);
    await waitFor(() => expect(rowsOf("Fantasy Sim")).toEqual([...SIM_LEAGUE_BASE, "Chat"]));
  });

  it("a solo game gets the Sim group too", () => {
    go("/gm-game", {}, "game=g1");
    render(<NavSheet open onClose={() => {}} leagueId={null} leagueName="" />);
    expect(groupTitles()).toEqual(["Fantasy Sim", "General", "Getting started", "Account"]);
  });

  it.each([
    ["/gm-game", {}, false, false],
    ["/gm-game", {}, true, true],
    ["/sim-leagues/abc", { id: "abc" }, true, true],
    ["/sim-leagues/abc", { id: "abc" }, false, false],
  ] as const)("the phone sheet and the desktop side menu list the same Sim rows on %s (flags on: %s)", async (path, params, on, chat) => {
    go(path, params);
    flags.daily = flags.gauntlet = on;
    flags.chat = chat;
    resetSimSwitchesForTests();
    const sheet = render(<NavSheet open onClose={() => {}} leagueId={null} leagueName="" />);
    const expected = on || chat ? await waitFor(() => { const r = rowsOf("Fantasy Sim"); expect(r.length).toBeGreaterThan(path === "/gm-game" ? 2 : 6); return r; }) : rowsOf("Fantasy Sim");
    sheet.unmount();
    render(<DesktopSidebar />);
    await waitFor(() => {
      const group = screen.getAllByText("Fantasy Sim").find((el) => el.className.includes("text-xs"))?.parentElement as HTMLElement;
      expect(Array.from(group.querySelectorAll("a")).map((a) => a.textContent)).toEqual(expected);
    });
  });
});

describe("the sheet outside the Fantasy Sim", () => {
  it("a real league keeps League, GM Tools, General, Getting started, Account and no Sim group", () => {
    go("/dashboard/league-1", { leagueId: "league-1" }, "name=Revivalry");
    render(<NavSheet open onClose={() => {}} leagueId="league-1" leagueName="Revivalry" />);
    expect(groupTitles()).toEqual(["Revivalry", "GM Tools", "General", "Getting started", "Account"]);
    expect(screen.queryByText("Daily Season")).toBeNull();
  });

  it("All your leagues keeps General, Getting started and Account and the open-a-league note", () => {
    go("/leagues");
    render(<NavSheet open onClose={() => {}} leagueId={null} leagueName="" />);
    expect(groupTitles()).toEqual(["General", "Getting started", "Account"]);
    expect(screen.getByText(NAV_SHEET_NO_LEAGUE_NOTE)).toBeInTheDocument();
    // Getting started: Features and the first league guide, each a plain link.
    expect(screen.getByRole("link", { name: /Features/ })).toHaveAttribute("href", "/features");
    expect(screen.getByRole("link", { name: /First league guide/ })).toHaveAttribute("href", "/start-your-first-league");
  });
});
