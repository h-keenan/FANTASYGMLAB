import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DesktopSidebar } from "./DesktopSidebar";
import { useAuth } from "@/context/AuthContext";

vi.mock("@/context/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useParams: () => ({}),
  useSearchParams: () => new URLSearchParams(),
}));

function mockAuth(session: unknown) {
  vi.mocked(useAuth).mockReturnValue({ session, loading: false } as never);
}

describe("DesktopSidebar founder entry", () => {
  it("hides Founder Analytics for an ordinary account", () => {
    mockAuth({ user: { id: "u1", app_metadata: {} } });
    render(<DesktopSidebar />);
    expect(screen.queryByText("Founder Analytics")).not.toBeInTheDocument();
  });

  it("ignores a client-editable user_metadata flag", () => {
    mockAuth({ user: { id: "u1", app_metadata: {}, user_metadata: { founder_ops: true } } });
    render(<DesktopSidebar />);
    expect(screen.queryByText("Founder Analytics")).not.toBeInTheDocument();
  });

  it("shows a link to /founder-analytics when app_metadata.founder_ops is true", () => {
    mockAuth({ user: { id: "f1", app_metadata: { founder_ops: true } } });
    render(<DesktopSidebar />);
    expect(screen.getByText("Founder Analytics").closest("a")).toHaveAttribute("href", "/founder-analytics");
  });
});

describe("DesktopSidebar on the sample league", () => {
  it("shows the sample views and only destinations that work without a league", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      usePathname: () => "/sample-league",
      useParams: () => ({}),
      useSearchParams: () => new URLSearchParams(),
    }));
    const { DesktopSidebar: Sidebar } = await import("./DesktopSidebar");
    const { useAuth: auth } = await import("@/context/AuthContext");
    vi.mocked(auth).mockReturnValue({ session: { user: { id: "f1", app_metadata: { founder_ops: true } } }, loading: false } as never);
    render(<Sidebar />);
    expect(screen.getByTestId("sample-sidebar-views")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Trade" })).toBeInTheDocument();
    expect(screen.queryByText(/Open a league from Home/)).not.toBeInTheDocument();
    expect(screen.queryByText("Portfolio")).not.toBeInTheDocument();
    expect(screen.queryByText("Home")).not.toBeInTheDocument();
    expect(screen.getByText("News")).toBeInTheDocument();
    expect(screen.getAllByText("Account").length).toBeGreaterThan(0);
    // The founder keeps the founder entry.
    expect(screen.getByText("Founder Analytics")).toBeInTheDocument();
  });
});

describe("DesktopSidebar signed out", () => {
  it("shows the sample views for a signed-out visitor on the sample league, with only league-free destinations", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({ usePathname: () => "/sample-league", useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));
    const { DesktopSidebar: Sidebar } = await import("./DesktopSidebar");
    const { useAuth: auth } = await import("@/context/AuthContext");
    vi.mocked(auth).mockReturnValue({ session: null, loading: false } as never);
    render(<Sidebar />);
    expect(screen.getByTestId("sample-sidebar-views")).toBeInTheDocument();
    expect(screen.queryByText("Founder Analytics")).not.toBeInTheDocument();
  });

  it("stays off the landing page", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({ usePathname: () => "/", useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));
    const { DesktopSidebar: Sidebar } = await import("./DesktopSidebar");
    const { useAuth: auth } = await import("@/context/AuthContext");
    vi.mocked(auth).mockReturnValue({ session: null, loading: false } as never);
    const { container } = render(<Sidebar />);
    expect(container.querySelector("nav")).toBeNull();
  });
});

describe("DesktopSidebar owns section navigation from 1024 (the page tab strips step aside)", () => {
  it("lists the Trades family's Finder, Grade a trade and History under Trade Hub, lit on the active one", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      usePathname: () => "/trade-finder/L1",
      useParams: () => ({ leagueId: "L1" }),
      useSearchParams: () => new URLSearchParams("name=Alpha"),
    }));
    const { DesktopSidebar: Sidebar } = await import("./DesktopSidebar");
    const { useAuth: auth } = await import("@/context/AuthContext");
    vi.mocked(auth).mockReturnValue({ session: { user: { id: "u1", app_metadata: {} } }, loading: false } as never);
    render(<Sidebar />);
    const tabs = screen.getAllByTestId("sidebar-family-tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Finder", "Grade a trade", "History"]);
    expect(tabs[0]).toHaveAttribute("aria-current", "page");
    expect(tabs[1]).not.toHaveAttribute("aria-current");
    // The Team family's four tabs already have their own entries, so nothing is duplicated for it.
    expect(screen.getByText("My Team").closest("a")).toBeInTheDocument();
  });
});

describe("DesktopSidebar on Fantasy Sim's own pages", () => {
  it.each(["/friends", "/sim-leagues/abc", "/sim-lobby/K7QX2M", "/gm-game"])("keeps Fantasy Sim lit on %s and nothing else", async (path) => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({ usePathname: () => path, useParams: () => ({}), useSearchParams: () => new URLSearchParams() }));
    const { DesktopSidebar: Sidebar } = await import("./DesktopSidebar");
    const { useAuth: auth } = await import("@/context/AuthContext");
    vi.mocked(auth).mockReturnValue({ session: { user: { id: "u1", app_metadata: {} } }, loading: false } as never);
    const { container } = render(<Sidebar />);
    const lit = [...container.querySelectorAll('[aria-current="page"]')].map((el) => el.textContent);
    expect(lit).toEqual(["Fantasy Sim"]);
  });
});
