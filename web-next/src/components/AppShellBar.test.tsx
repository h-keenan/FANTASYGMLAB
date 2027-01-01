import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppShellBar } from "./AppShellBar";
import { useSimNotifications } from "./SimNotificationBell";
import { api } from "@/lib/api";

const nav = vi.hoisted(() => ({ pathname: "/dashboard/league-1", leagueId: "league-1" as string | undefined, search: "", visible: true }));
vi.mock("@/context/ValuationLensContext", () => ({
  useValuationLens: () => ({ lens: "Dynasty", setLens: () => {}, lensReady: true }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useParams: () => (nav.leagueId ? { leagueId: nav.leagueId } : {}),
  useSearchParams: () => new URLSearchParams(nav.search || "name=My%20League"),
}));
vi.mock("@/lib/useShellNav", () => ({ useShellNav: () => ({ enabled: nav.visible, barVisible: nav.visible }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: "u1" } } }) }));
vi.mock("@/lib/useIsPro", () => ({ useIsPro: () => false }));

describe("AppShellBar", () => {
  it("renders nothing when the shell is off", () => {
    nav.visible = false;
    const { container } = render(<AppShellBar />);
    expect(container).toBeEmptyDOMElement();
    nav.visible = true;
  });

  it("is a league-aware nav: Today lit on the dashboard, links carry the league", () => {
    render(<AppShellBar />);
    const bar = screen.getByRole("navigation", { name: "League sections" });
    expect(within(bar).getByRole("link", { name: "Today" })).toHaveAttribute("aria-current", "page");
    expect(within(bar).getByRole("link", { name: "Trades" })).toHaveAttribute("href", "/trade-hub/league-1?name=My%20League");
    expect(within(bar).getByRole("button", { name: "More" })).toBeInTheDocument();
    expect(document.getElementById("shell-action-slot")).not.toBeNull();
  });

  it.each([
    ["/leagues", "Leagues"],
    ["/moves", "Moves"],
    ["/news", "News"],
  ])("All your leagues is Leagues / Moves / News / More and %s lights %s (Fantasy Sim is in the header switcher)", (path, lit) => {
    nav.pathname = path;
    nav.leagueId = undefined;
    render(<AppShellBar />);
    const bar = screen.getByRole("navigation", { name: "Main sections" });
    expect(within(bar).getAllByRole("link").map((l) => l.textContent)).toEqual(["Leagues", "Moves", "News"]);
    expect(within(bar).getByRole("link", { name: lit })).toHaveAttribute("aria-current", "page");
    expect(within(bar).getByRole("button", { name: "More" })).toBeInTheDocument();
    nav.pathname = "/dashboard/league-1";
    nav.leagueId = "league-1";
  });

  it.each([
    ["/gm-game", "Home"],
    ["/sim-leagues", "Leagues"],
    ["/sim-lobby/K7QX2M", "Leagues"],
    ["/sim-daily/leaderboard", "Home"],
  ])("the Fantasy Sim home and its pages: Home / Leagues / More while friends is off (%s lights %s)", (path, lit) => {
    nav.pathname = path;
    nav.leagueId = undefined;
    render(<AppShellBar />);
    const bar = screen.getByRole("navigation", { name: "Fantasy Sim sections" });
    expect(within(bar).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Leagues"]);
    expect(within(bar).getByRole("link", { name: lit })).toHaveAttribute("aria-current", "page");
    expect(within(bar).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/gm-game");
    nav.pathname = "/dashboard/league-1";
    nav.leagueId = "league-1";
  });

  it("Social is in the header, not in the bar: opened from the Fantasy Sim home it keeps that bar", () => {
    const spy = vi.spyOn(api, "getFriendsCount").mockResolvedValue({ ok: true, count: 0 } as never);
    nav.pathname = "/friends";
    nav.leagueId = undefined;
    nav.search = "sim=home";
    render(<AppShellBar />);
    const bar = screen.getByRole("navigation", { name: "Fantasy Sim sections" });
    expect(within(bar).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Leagues"]);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
    nav.search = "";
    nav.pathname = "/dashboard/league-1";
    nav.leagueId = "league-1";
  });

  it("Social opened from a real league keeps that league's bar", () => {
    nav.pathname = "/friends";
    nav.leagueId = undefined;
    nav.search = "league=league-1&name=My%20League";
    render(<AppShellBar />);
    const bar = screen.getByRole("navigation", { name: "League sections" });
    expect(within(bar).getByRole("link", { name: "Today" })).toHaveAttribute("href", "/dashboard/league-1?name=My%20League");
    nav.search = "";
    nav.pathname = "/dashboard/league-1";
    nav.leagueId = "league-1";
  });

  it("inside a shared Sim league the bar is that league's own sections, each a real page, with the solo game's tab names", () => {
    nav.pathname = "/sim-leagues/abc/lineup";
    nav.leagueId = undefined;
    render(<AppShellBar />);
    const bar = screen.getByRole("navigation", { name: "Fantasy Sim league sections" });
    expect(within(bar).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Home", "/sim-leagues/abc"],
      ["Team", "/sim-leagues/abc/lineup"],
      ["Players", "/sim-leagues/abc/players"],
      ["Trades", "/sim-leagues/abc/trades"],
    ]);
    expect(within(bar).getByRole("link", { name: "Team" })).toHaveAttribute("aria-current", "page");
    expect(within(bar).getByRole("button", { name: "More" })).toBeInTheDocument();
    nav.pathname = "/dashboard/league-1";
    nav.leagueId = "league-1";
  });

  it("More opens the full grouped menu with Pro markers from the shared catalog", async () => {
    render(<AppShellBar />);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = await screen.findByRole("navigation", { name: "All pages" });
    // The one shared sheet (lib/navSheet.ts): league pages under the league name, then GM Tools, General, Account.
    const league = within(menu).getAllByRole("region").find((r) => r.querySelector('a[href^="/waivers"]'));
    expect(league).toBeTruthy();
    expect(within(league as HTMLElement).queryByRole("link", { name: /GM Plan/ })).toBeNull();
    const tools = within(menu).getByRole("region", { name: "GM Tools" });
    expect(within(tools).getByRole("link", { name: /GM Plan/ })).toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: /Today/ })).toBeInTheDocument();
    expect(within(menu).getByRole("link", { name: /Fantasy Sim/ })).toBeInTheDocument();
    expect(within(menu).getAllByTestId("nav-pro-marker").length).toBeGreaterThan(0);
  });

  it("the More tab carries no count, even while a Sim page has unread notifications", async () => {
    const spy = vi.spyOn(api, "getSimNotifications").mockResolvedValue({
      seq: 30,
      items: [{ id: "k:30", seq: 30, week: 7, kind: "k", icon: "injury", headline: "Marcus Lane is out 3 weeks", target: { screen: "team" } }],
    } as never);
    function SimPage() {
      useSimNotifications({ gameId: "g1", game: { week: 7 }, tick: 0, openPlayer: () => {} } as never);
      return null;
    }
    render(
      <>
        <SimPage />
        <AppShellBar />
      </>,
    );
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(spy).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "More" })).toBeInTheDocument();
    spy.mockRestore();
  });
});
