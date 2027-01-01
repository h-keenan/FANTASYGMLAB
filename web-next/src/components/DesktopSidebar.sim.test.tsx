import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DesktopSidebar } from "./DesktopSidebar";
import { resetSimSwitchesForTests } from "@/lib/useSimSwitches";

const at = vi.hoisted(() => ({ path: "/" }));
// What the server has switched on (the same reads the Sim pages make); everything off until a test turns it on.
const flags = vi.hoisted(() => ({ daily: false, gauntlet: false, chat: false }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      getDaily: async () => (flags.daily ? { ok: true, day: "2027-01-04", you: { status: "none" } } : { ok: false, reason: "unavailable" }),
      getGauntlet: async () => (flags.gauntlet ? { ok: true, state: "none", rules: {} } : { ok: false, reason: "unavailable" }),
      getLeagueHome: async () => ({ ok: true, ...(flags.chat ? { chat: { available: true } } : {}) }),
    },
  };
});
beforeEach(() => {
  flags.daily = flags.gauntlet = flags.chat = false;
  resetSimSwitchesForTests();
});
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: "u1", app_metadata: {} } }, loading: false }) }));
vi.mock("next/navigation", () => ({ usePathname: () => at.path, useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));

describe("DesktopSidebar on Fantasy Sim's own pages", () => {
  // The Sim place's own group (lib/headerPlace.ts placeMenuGroup) lights the section you are in; General's "Fantasy Sim" row steps aside there.
  it.each([
    ["/sim-leagues/abc", ["League home"]],
    ["/sim-leagues/abc/chat", ["Chat"]],
    ["/sim-lobby/K7QX2M", ["Leagues"]],
    ["/sim-gauntlet", ["The Gauntlet"]],
    ["/gm-game", ["Fantasy Sim home"]],
  ])("lights exactly one row on %s", async (path, lit) => {
    at.path = path;
    flags.gauntlet = flags.chat = true;
    render(<DesktopSidebar />);
    await waitFor(() => expect(screen.getAllByRole("link", { current: "page" }).map((el) => el.textContent)).toEqual(lit));
    expect(screen.getAllByRole("link", { current: "page" }).map((el) => el.textContent)).toEqual(lit);
  });

  it("a Sim league adds its own pages to the menu, with the League page and Chat only when chat is on; nothing from General or Account goes", async () => {
    at.path = "/sim-leagues/abc";
    const { unmount } = render(<DesktopSidebar />);
    const rows = () => {
      const group = screen.getAllByText("Fantasy Sim").find((el) => el.className.includes("text-xs"))?.parentElement as HTMLElement;
      return Array.from(group.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")]);
    };
    const base = [
      ["Fantasy Sim home", "/gm-game"],
      ["League home", "/sim-leagues/abc"],
      ["Team", "/sim-leagues/abc/lineup"],
      ["Players", "/sim-leagues/abc/players"],
      ["Trades", "/sim-leagues/abc/trades"],
      ["League standings", "/sim-leagues/abc/league"],
    ];
    expect(rows()).toEqual(base);
    expect(screen.getByRole("link", { name: /^Account/ })).toBeInTheDocument();
    unmount();
    flags.chat = true;
    resetSimSwitchesForTests();
    render(<DesktopSidebar />);
    await waitFor(() => expect(rows()).toEqual([...base, ["Chat", "/sim-leagues/abc/chat"]]));
  });

  it("the Sim home lists Daily Season and The Gauntlet only when the server has them on", async () => {
    at.path = "/gm-game";
    const { unmount } = render(<DesktopSidebar />);
    expect(screen.getByRole("link", { name: "Leagues" })).toHaveAttribute("href", "/sim-leagues");
    expect(screen.queryByRole("link", { name: "Daily Season" })).toBeNull();
    expect(screen.queryByRole("link", { name: "The Gauntlet" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Ranked/);
    unmount();
    flags.daily = flags.gauntlet = true;
    resetSimSwitchesForTests();
    render(<DesktopSidebar />);
    expect(await screen.findByRole("link", { name: "The Gauntlet" })).toHaveAttribute("href", "/sim-gauntlet");
    expect(screen.getByRole("link", { name: "Daily Season" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Account/ })).toBeInTheDocument();
  });

  it("does not light Fantasy Sim on News", () => {
    at.path = "/news";
    render(<DesktopSidebar />);
    expect(screen.getByText("Fantasy Sim").closest("a")).not.toHaveAttribute("aria-current");
  });
});
