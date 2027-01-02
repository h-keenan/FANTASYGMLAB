import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ShellHeader } from "./ShellHeader";
import { resetHeaderChips, setHeaderChips } from "@/lib/headerContext";
import { HEADER_SPORTS } from "@/lib/headerContext.model";
import { supabase } from "@/lib/supabase";

/** UI pass 7: the shell header is league identity + a context ribbon on tab pages (no page title), a titled header on detail pages, and the switcher is a sheet. */

const nav = vi.hoisted(() => ({ pathname: "/dashboard/L1" }));
const mockSearchParams = { get: vi.fn() };
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useParams: () => ({ leagueId: "L1" }),
  useSearchParams: () => mockSearchParams,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/useShellNav", () => ({ useShellNav: () => ({ enabled: true, barVisible: true }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: "u1" } }, loading: false }) }));
vi.mock("@/lib/supabase", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/context/ValuationLensContext", async () => {
  const actual = await vi.importActual<typeof import("@/context/ValuationLensContext")>("@/context/ValuationLensContext");
  return { ...actual, useValuationLens: () => ({ lens: "Dynasty", setLens: vi.fn() }) };
});

function saved(rows: { league_id: string; league_name: string | null; sport?: string | null }[], error: unknown = null) {
  vi.mocked(supabase.from).mockReturnValue({ select: vi.fn().mockResolvedValue({ data: rows, error }) } as never);
}

beforeEach(() => {
  nav.pathname = "/dashboard/L1";
  mockSearchParams.get.mockImplementation((k: string) => (k === "name" ? "The Revivalry Dynasty Superflex League of Champions" : null));
  resetHeaderChips();
  saved([{ league_id: "L1", league_name: "The Revivalry Dynasty Superflex League of Champions" }, { league_id: "L2", league_name: "Donk" }]);
});

describe("ShellHeader", () => {
  it("a tab page shows league identity (crest, full wrapping name, lens) and no visible page title", async () => {
    render(<ShellHeader actions={<span>actions</span>} />);
    const identity = screen.getByTestId("league-identity");
    expect(identity).toHaveTextContent("The Revivalry Dynasty Superflex League of Champions");
    expect(identity).toHaveTextContent("Dynasty");
    expect(screen.getByTestId("product-tile-football")).toBeInTheDocument();
    // The page name is for screen readers only (the bottom pill names the page).
    expect(screen.getByTestId("shell-title")).toHaveClass("sr-only");
    await waitFor(() => expect(supabase.from).toHaveBeenCalled());
  });

  it("football output is unchanged: subline, aria-label, no switcher, no ribbon", async () => {
    render(<ShellHeader actions={null} />);
    const identity = screen.getByTestId("league-identity");
    expect(identity).toHaveAttribute("aria-label", "The Revivalry Dynasty Superflex League of Champions, Football, Dynasty. Switch league or game");
    expect(identity.querySelector(".text-caption")?.textContent?.trim()).toBe("Football ·\u00a0Dynasty");
    expect(screen.queryByTestId("sport-switcher")).toBeNull();
    expect(screen.queryByTestId("header-ribbon")).toBeNull();
    await waitFor(() => expect(supabase.from).toHaveBeenCalled());
  });

  it("a fixture second sport shows the switcher, and a lens-less league omits the lens", async () => {
    HEADER_SPORTS.push({ id: "fixture", label: "Fixture", hasData: true, hasLens: false, identitySubline: () => null, staticChips: () => [] });
    try {
      saved([{ league_id: "L1", league_name: "Donk", sport: "fixture" }]);
      render(<ShellHeader actions={null} />);
      expect(screen.getByTestId("sport-switcher")).toHaveTextContent("Football");
      await waitFor(() => expect(screen.getByTestId("league-identity")).not.toHaveTextContent("lens"));
      expect(screen.getByTestId("league-identity").getAttribute("aria-label")).not.toMatch(/lens/);
    } finally {
      HEADER_SPORTS.pop();
    }
  });

  it("the ribbon shows the chips the page registered, and folds on scroll", async () => {
    render(<ShellHeader actions={null} />);
    act(() => setHeaderChips({}, [{ key: "wk", text: "Wk 10" }, { key: "rec", text: "7-1" }]));
    expect(screen.getByTestId("header-ribbon")).toHaveTextContent("Wk 10");
    expect(screen.getByTestId("header-ribbon")).toHaveTextContent("7-1");
    const header = screen.getByTestId("shell-header");
    expect(header).toHaveAttribute("data-collapsed", "false");
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 60, configurable: true });
      window.dispatchEvent(new Event("scroll"));
    });
    expect(header).toHaveAttribute("data-collapsed", "true");
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
  });

  it("a detail page keeps its title and gets a crest button instead of the identity block", () => {
    nav.pathname = "/gm-plan/L1";
    render(<ShellHeader actions={null} />);
    expect(screen.getByTestId("shell-title")).not.toHaveClass("sr-only");
    expect(screen.getByTestId("shell-title")).toHaveTextContent("GM Plan");
    expect(screen.queryByTestId("league-identity")).toBeNull();
    expect(screen.queryByTestId("header-ribbon")).toBeNull();
  });

  it("tapping the identity opens the menu with league cards, the connect link and the sample league", async () => {
    render(<ShellHeader actions={null} />);
    fireEvent.click(screen.getByTestId("league-identity"));
    expect(await screen.findByRole("dialog", { name: "Menu" })).toBeInTheDocument();
    // The two leagues, then "All your leagues"; Fantasy Sim home is on the other side of the switch.
    await waitFor(() => expect(screen.getAllByTestId("place-row")).toHaveLength(3));
    expect(screen.getByRole("link", { name: /Add a league/ })).toHaveAttribute("href", "/connect-league");
    expect(screen.getByRole("link", { name: /Try the sample league/ })).toHaveAttribute("href", "/sample-league");
    fireEvent.click(screen.getByRole("radio", { name: /^Fantasy Sim/ }));
    expect(await screen.findByRole("button", { name: /Fantasy Sim home/ })).toBeInTheDocument();
    // 2 leagues: no search field (it shows from 6).
    expect(screen.queryByRole("searchbox", { name: "Search leagues" })).toBeNull();
  });

  it("shows a clear error with Try again when the league list fails to load", async () => {
    saved([], { message: "boom" });
    render(<ShellHeader actions={null} />);
    fireEvent.click(screen.getByTestId("league-identity"));
    expect(await screen.findByTestId("league-switcher-error")).toHaveTextContent(/Your (other )?leagues didn't load/);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1)); // each side has its own; only the side showing has its button
    saved([{ league_id: "L1", league_name: "A" }, { league_id: "L2", league_name: "B" }]);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByTestId("league-switcher-error")).toBeNull());
  });

  it("search appears from 6 leagues and filters", async () => {
    saved(Array.from({ length: 7 }, (_, i) => ({ league_id: `X${i}`, league_name: i === 3 ? "Gridiron Gurus" : `League ${i}` })));
    render(<ShellHeader actions={null} />);
    fireEvent.click(screen.getByTestId("league-identity"));
    const search = await screen.findByRole("searchbox", { name: "Search leagues" });
    fireEvent.change(search, { target: { value: "grid" } });
    await waitFor(() => expect(screen.getAllByTestId("place-row").filter((r) => /Gridiron/.test(r.textContent ?? ""))).toHaveLength(1));
    expect(screen.queryByText("League 0")).toBeNull();
  });
});
