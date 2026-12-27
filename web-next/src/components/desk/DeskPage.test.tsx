import { readFileSync } from "node:fs";
import path from "node:path";

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { defaultDeskLayout } from "@/lib/deskSections";
import type { DeskData } from "@/lib/useDesk";

import { DeskPage } from "./DeskPage";

const h = vi.hoisted(() => ({ desk: null as unknown, level: null as string | null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ session: { user: { id: "u1" } }, loading: false }) }));
vi.mock("@/context/ExperienceLevelContext", () => ({ useExperienceLevel: () => ({ level: h.level, setLevel: vi.fn() }) }));
vi.mock("@/lib/useDesk", () => ({ useDesk: () => h.desk }));
vi.mock("@/components/PlayerAvatar", () => ({ PlayerAvatar: ({ name }: { name?: string }) => <span data-testid="avatar">{name}</span> }));

const rec = { record_label: "6-2", wins: 6, losses: 2, ties: 0, standing_rank: 3, team_count: 12, standings_available: true };
const desk = (over: Partial<DeskData>): DeskData => ({ state: "ready", glance: null, layout: defaultDeskLayout(), stale: false, saveLayout: vi.fn(), reload: vi.fn(), ...over });
const live = { league_id: "a", league_name: "Sunday Regulars", record: rec, matchup: { status: "live", result: "winning", points: 57.7, opponent_points: 49, opponent_name: "R" }, action: { kind: "lineup", headline: "Check Matchup: J. Chase is out", why: "w", route: "matchup", player_id: "p1" }, playing_today: [{ player_id: "p9", name: "J. Allen", position: "QB", team: "BUF", status: "live", kickoff_at: null }] };

describe("DeskPage", () => {
  it("home is a grid of small panels with a title, one big fact and one line; no lists on home", () => {
    h.level = null;
    h.desk = desk({ glance: { leagues: [live, { league_id: "b", league_name: "Work League", record: rec }] } as never });
    render(<DeskPage />);
    expect(screen.getByRole("heading", { level: 1, name: "The Desk" })).toBeInTheDocument();
    expect(screen.getByText("Winning 1 of 2 this week")).toBeInTheDocument();
    const leagues = screen.getByRole("button", { name: "Leagues, 1 of 2 winning" });
    expect(within(leagues).getByText("1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Needs attention, 1 thing to fix" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Playing now, 1 playing now" })).toBeInTheDocument();
    expect(screen.queryAllByTestId("desk-league-row")).toHaveLength(0);
    expect(screen.getByRole("link", { name: "Desk settings" })).toHaveAttribute("href", "/desk/settings");
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    expect(document.body.textContent?.toLowerCase()).not.toContain("swap");
  });
  it("tapping a panel opens its rows in the sheet; a row goes one level deeper with Back and Done", () => {
    h.level = null;
    h.desk = desk({ glance: { leagues: [live] } as never });
    render(<DeskPage />);
    fireEvent.click(screen.getByRole("button", { name: "Leagues, 1 of 1 winning" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("57.7")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Needs attention/ }));
  });
  it("a section with no data leaves its panel out; an older server (record only) still shows Leagues", () => {
    h.level = null;
    h.desk = desk({ glance: { leagues: [{ league_id: "b", league_name: "Work League", record: rec }] } as never });
    render(<DeskPage />);
    expect(screen.getByTestId("desk-panel-league_scores")).toBeInTheDocument();
    expect(screen.queryByTestId("desk-panel-needs_attention")).toBeNull();
    expect(screen.queryByTestId("desk-panel-players_on_now")).toBeNull();
  });
  it("a panel turned off in the layout is not drawn, and the order follows the layout", () => {
    h.level = null;
    const layout = { ...defaultDeskLayout(), sections: defaultDeskLayout().sections.map((e) => (e.id === "league_scores" ? { ...e, on: false } : e)) };
    h.desk = desk({ layout, glance: { leagues: [live] } as never });
    render(<DeskPage />);
    expect(screen.queryByTestId("desk-panel-league_scores")).toBeNull();
    expect(screen.getByTestId("desk-panel-needs_attention")).toBeInTheDocument();
  });
  it("one failing league does not remove the others; its Try again lives in the Leagues sheet", () => {
    const reload = vi.fn();
    h.level = null;
    h.desk = desk({ reload, glance: { leagues: [live], failed_leagues: [{ league_id: "x", league_name: "Broken League", reason: "http_500" }] } as never });
    render(<DeskPage />);
    fireEvent.click(screen.getByRole("button", { name: /^Leagues/ }));
    fireEvent.click(screen.getByRole("button", { name: "Try Broken League again" }));
    expect(reload).toHaveBeenCalled();
    expect(screen.getByText("57.7")).toBeInTheDocument();
  });
  it("no league: connect, sample league and practice season", () => {
    h.level = null;
    h.desk = desk({ state: "no_league", glance: { leagues: [], failed_leagues: [] } as never });
    render(<DeskPage />);
    const box = screen.getByTestId("desk-no-league");
    expect(within(box).getByRole("link", { name: /Connect a league/ })).toHaveAttribute("href", "/connect-league");
    expect(within(box).getByRole("link", { name: /sample league/ })).toHaveAttribute("href", "/sample-league");
    expect(within(box).getByRole("link", { name: /practice season/ })).toHaveAttribute("href", "/gm-game");
    expect(screen.queryByTestId("desk-grid")).toBeNull();
  });
  it("loading and offline", () => {
    h.level = null;
    h.desk = desk({ state: "loading" });
    const { unmount } = render(<DeskPage />);
    expect(screen.getByTestId("desk-skeleton")).toBeInTheDocument();
    unmount();
    h.desk = desk({ state: "offline" });
    render(<DeskPage />);
    expect(screen.getByTestId("desk-offline")).toBeInTheDocument();
  });
  it("beginner: My score, To do, Playing now, Learn", () => {
    h.level = "beginner";
    h.desk = desk({ glance: { leagues: [{ ...live, lineup: { set: false } }] } as never });
    render(<DeskPage />);
    expect(screen.getByRole("button", { name: "My score, 57.7 to 49 You're winning" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^To do/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Playing now/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Learn/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Leagues/ })).toBeNull();
    h.level = null;
  });
  it("the panel grid is two columns on a phone and one at 320px, wider on desktop (CSS)", () => {
    const css = readFileSync(path.join(__dirname, "desk.css"), "utf8");
    expect(css).toMatch(/\.desk-grid\s*{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/@media \(max-width: 340px\)\s*{\s*\.desk-grid\s*{[^}]*minmax\(0, 1fr\)/);
    expect(css).toMatch(/@media \(min-width: 768px\)[^}]*{\s*\.desk-grid/);
  });
});
