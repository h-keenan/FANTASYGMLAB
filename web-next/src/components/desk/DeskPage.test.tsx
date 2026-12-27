import { readFileSync } from "node:fs";
import path from "node:path";

import { render, screen, within } from "@testing-library/react";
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
const desk = (over: Partial<DeskData>): DeskData => ({ state: "ready", glance: null, layout: defaultDeskLayout(), stale: false, saveLayout: vi.fn(), reload: vi.fn(), refresh: vi.fn(), ...over });
const live = { league_id: "a", league_name: "Sunday Regulars", record: rec, matchup: { status: "live", result: "winning", points: 57.7, opponent_points: 49, opponent_name: "R" }, playing_today: [{ player_id: "4984", name: "J. Allen", position: "QB", team: "BUF", status: "live", kickoff_at: null, points: 21.8 }] };
const games = [{ away: "NE", home: "BUF", away_score: 17, home_score: 24, state: "in", label: "Q4 2:11" }];

describe("DeskPage", () => {
  it("is a live display: a panel per league, Your players and NFL games, each a link to an existing page; no pop-ups", () => {
    h.level = null;
    h.desk = desk({ glance: { leagues: [live, { league_id: "b", league_name: "Work League", record: rec }], nfl_games: games, updated_at: "2026-09-13T20:00:00Z" } as never });
    render(<DeskPage />);
    expect(screen.getByRole("heading", { level: 1, name: "The Desk" })).toBeInTheDocument();
    const league = within(screen.getByTestId("desk-panel-league:a")).getByRole("link");
    expect(league).toHaveAttribute("href", "/dashboard/a?name=Sunday%20Regulars");
    expect(within(league).getByText("57.7")).toBeInTheDocument();
    expect(within(screen.getByTestId("desk-panel-players_on_now")).getByText("21.8")).toBeInTheDocument();
    expect(within(screen.getByTestId("desk-panel-nfl_games")).getByText("Q4 2:11")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByTestId("desk-panel-needs_attention")).toBeNull();
    expect(screen.getByRole("link", { name: "Desk settings" })).toHaveAttribute("href", "/desk/settings");
    expect(document.body.textContent?.toLowerCase()).not.toContain("swap");
  });
  it("photos are initials from the existing avatar, and team colour fades paint on the starter's league", () => {
    h.level = null;
    h.desk = desk({ glance: { leagues: [live], nfl_games: games } as never });
    render(<DeskPage />);
    expect(document.querySelector(".desk-band")).not.toBeNull();
    expect(document.querySelector(".desk-game-fade")).not.toBeNull();
  });
  it("a panel with no data leaves itself out; an older server (record only) still shows every league", () => {
    h.level = null;
    h.desk = desk({ glance: { leagues: [{ league_id: "b", league_name: "Work League", record: rec }] } as never });
    render(<DeskPage />);
    expect(screen.getByTestId("desk-panel-league:b")).toBeInTheDocument();
    expect(screen.queryByTestId("desk-panel-players_on_now")).toBeNull();
    expect(screen.queryByTestId("desk-panel-nfl_games")).toBeNull();
  });
  it("shows when the data was read when nothing is live", () => {
    h.level = null;
    const old = new Date(Date.now() - 5 * 60_000).toISOString();
    h.desk = desk({ glance: { leagues: [{ league_id: "b", league_name: "Work League", record: rec }], updated_at: old } as never });
    render(<DeskPage />);
    expect(screen.getByTestId("desk-updated")).toHaveTextContent("Updated 5 min ago");
  });
  it("polls only while something is live and the page is visible", () => {
    vi.useFakeTimers();
    try {
      h.level = null;
      const refresh = vi.fn();
      h.desk = desk({ refresh, glance: { leagues: [live], nfl_games: games } as never });
      const { unmount } = render(<DeskPage />);
      vi.advanceTimersByTime(31_000);
      expect(refresh).toHaveBeenCalledTimes(1);
      unmount();
      const idle = vi.fn();
      h.desk = desk({ refresh: idle, glance: { leagues: [{ league_id: "b", league_name: "Work League", record: rec }] } as never });
      render(<DeskPage />);
      vi.advanceTimersByTime(120_000);
      expect(idle).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it("one failing league keeps the others; its panel says so", () => {
    h.level = null;
    h.desk = desk({ glance: { leagues: [live], failed_leagues: [{ league_id: "x", league_name: "Broken League", reason: "http_500" }] } as never });
    render(<DeskPage />);
    expect(screen.getByTestId("desk-panel-league:a")).toBeInTheDocument();
    expect(screen.getByTestId("desk-panel-league:x")).toHaveTextContent("Broken League");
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
  it("beginner: one matchup, your players, NFL games", () => {
    h.level = "beginner";
    h.desk = desk({ glance: { leagues: [live, { league_id: "b", league_name: "Work League", record: rec }], nfl_games: games } as never });
    render(<DeskPage />);
    expect(screen.getByTestId("desk-panel-league:a")).toBeInTheDocument();
    expect(screen.queryByTestId("desk-panel-league:b")).toBeNull();
    expect(screen.getByTestId("desk-panel-players_on_now")).toBeInTheDocument();
    expect(screen.getByTestId("desk-panel-nfl_games")).toBeInTheDocument();
    h.level = null;
  });
  it("one column on a phone, two on desktop (CSS)", () => {
    const css = readFileSync(path.join(__dirname, "desk.css"), "utf8");
    expect(css).toMatch(/\.desk-grid\s*{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
    expect(css).toMatch(/@media \(min-width: 1024px\)\s*{\s*\.desk-grid\s*{[^}]*3fr\) minmax\(0, 2fr\)/);
  });
  it("Desk fades and blur live only in DeskSurface.css", () => {
    const css = readFileSync(path.join(__dirname, "desk.css"), "utf8");
    expect(css).not.toMatch(/gradient|blur\(|backdrop-filter/);
    expect(readFileSync(path.join(__dirname, "DeskSurface.css"), "utf8")).toMatch(/linear-gradient/);
  });
});
