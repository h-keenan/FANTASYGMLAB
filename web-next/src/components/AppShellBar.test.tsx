import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppShellBar } from "./AppShellBar";

const nav = vi.hoisted(() => ({ pathname: "/dashboard/league-1", leagueId: "league-1" as string | undefined, visible: true }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useParams: () => (nav.leagueId ? { leagueId: nav.leagueId } : {}),
  useSearchParams: () => new URLSearchParams("name=My%20League"),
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

  it("is the same five tabs inside a league: Desk / Team / Trades / Players / More, links on the league", () => {
    nav.pathname = "/trade-hub/league-1";
    render(<AppShellBar />);
    const bar = screen.getByRole("navigation", { name: "League sections" });
    expect(within(bar).getAllByRole("link").map((l) => l.textContent)).toEqual(["Desk", "Team", "Trades", "Players"]);
    expect(within(bar).getByRole("link", { name: "Trades" })).toHaveAttribute("aria-current", "page");
    expect(within(bar).getByRole("link", { name: "Desk" })).toHaveAttribute("href", "/desk");
    expect(within(bar).getByRole("button", { name: "More" })).toBeInTheDocument();
    expect(document.getElementById("shell-action-slot")).not.toBeNull();
    nav.pathname = "/dashboard/league-1";
  });

  it("outside a league it is the same bar, and Desk is lit on the Desk", () => {
    nav.pathname = "/desk";
    nav.leagueId = undefined;
    render(<AppShellBar />);
    const bar = screen.getByRole("navigation", { name: "Main sections" });
    expect(within(bar).getAllByRole("link").map((l) => l.textContent)).toEqual(["Desk", "Team", "Trades", "Players"]);
    expect(within(bar).getByRole("link", { name: "Desk" })).toHaveAttribute("aria-current", "page");
    nav.pathname = "/dashboard/league-1";
    nav.leagueId = "league-1";
  });

  it("More opens the full grouped menu with Pro markers from the shared catalog", () => {
    render(<AppShellBar />);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    const menu = screen.getByRole("navigation", { name: "All pages" });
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
});
