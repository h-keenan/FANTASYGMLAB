import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DesktopSidebar } from "./DesktopSidebar";

const at = vi.hoisted(() => ({ path: "/" }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: "u1", app_metadata: {} } }, loading: false }) }));
vi.mock("next/navigation", () => ({ usePathname: () => at.path, useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));

describe("DesktopSidebar on Fantasy Sim's own pages", () => {
  // The Sim place's own group (lib/headerPlace.ts placeMenuGroup) lights the section you are in; General's "Fantasy Sim" row steps aside there.
  it.each([
    ["/friends", ["Fantasy Sim home"]],
    ["/friends/add/abc", ["Fantasy Sim home"]],
    ["/sim-leagues/abc", ["League home"]],
    ["/sim-leagues/abc/chat", ["Chat"]],
    ["/sim-lobby/K7QX2M", ["Leagues"]],
    ["/sim-gauntlet", ["The Gauntlet"]],
    ["/gm-game", ["Fantasy Sim home"]],
  ])("lights exactly one row on %s", (path, lit) => {
    at.path = path;
    render(<DesktopSidebar />);
    expect(screen.getAllByRole("link", { current: "page" }).map((el) => el.textContent)).toEqual(lit);
  });

  it("a Sim league adds its own pages to the menu, and the home adds Leagues, Daily Season and The Gauntlet; nothing from General or Account goes", () => {
    at.path = "/sim-leagues/abc";
    const { unmount } = render(<DesktopSidebar />);
    const group = screen.getAllByText("Fantasy Sim").find((el) => el.className.includes("text-xs"))?.parentElement as HTMLElement;
    expect(Array.from(group.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Fantasy Sim home", "/gm-game"],
      ["League home", "/sim-leagues/abc"],
      ["Team", "/sim-leagues/abc/lineup"],
      ["Players", "/sim-leagues/abc/players"],
      ["Trades", "/sim-leagues/abc/trades"],
      ["Chat", "/sim-leagues/abc/chat"],
    ]);
    expect(screen.getByRole("link", { name: /^Account/ })).toBeInTheDocument();
    unmount();
    at.path = "/gm-game";
    render(<DesktopSidebar />);
    expect(screen.getByRole("link", { name: "Leagues" })).toHaveAttribute("href", "/sim-leagues");
    expect(screen.getByRole("link", { name: "Daily Season" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "The Gauntlet" })).toHaveAttribute("href", "/sim-gauntlet");
    expect(screen.getByRole("link", { name: /^Account/ })).toBeInTheDocument();
  });

  it("does not light Fantasy Sim on News", () => {
    at.path = "/news";
    render(<DesktopSidebar />);
    expect(screen.getByText("Fantasy Sim").closest("a")).not.toHaveAttribute("aria-current");
  });
});
