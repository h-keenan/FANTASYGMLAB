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
  it("shows the title, the summary, scores, the action and players on now", () => {
    h.level = null;
    h.desk = desk({ glance: { leagues: [live, { league_id: "b", league_name: "Work League", record: rec }] } as never });
    render(<DeskPage />);
    expect(screen.getByRole("heading", { level: 1, name: "The Desk" })).toBeInTheDocument();
    expect(screen.getByText("Winning 1 of 2 this week")).toBeInTheDocument();
    const rows = screen.getAllByTestId("desk-league-row");
    expect(within(rows[0]).getByText("57.7")).toBeInTheDocument();
    expect(rows[0]).toHaveAttribute("href", "/dashboard/a?name=Sunday%20Regulars");
    expect(screen.getByText("Check Matchup: J. Chase is out")).toBeInTheDocument();
    expect(screen.getByTestId("desk-section-players_on_now")).toBeInTheDocument();
    expect(screen.getByText("Search FantasyDesk")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/desk/edit");
    expect(document.body.textContent?.toLowerCase()).not.toContain("swap");
  });
  it("a section with no data leaves itself out and an older server (record only) still lists every league", () => {
    h.desk = desk({ glance: { leagues: [{ league_id: "b", league_name: "Work League", record: rec }] } as never });
    render(<DeskPage />);
    expect(screen.getByText("Work League")).toBeInTheDocument();
    expect(screen.queryByTestId("desk-section-needs_attention")).toBeNull();
    expect(screen.queryByTestId("desk-section-players_on_now")).toBeNull();
  });
  it("one failing league shows its own Try again and the rest stays", () => {
    const reload = vi.fn();
    h.desk = desk({ reload, glance: { leagues: [live], failed_leagues: [{ league_id: "x", league_name: "Broken League", reason: "http_500" }] } as never });
    render(<DeskPage />);
    fireEvent.click(screen.getByRole("button", { name: "Try Broken League again" }));
    expect(reload).toHaveBeenCalled();
    expect(screen.getByText("57.7")).toBeInTheDocument();
  });
  it("no league: connect, sample league and practice season", () => {
    h.desk = desk({ state: "no_league", glance: { leagues: [], failed_leagues: [] } as never });
    render(<DeskPage />);
    const box = screen.getByTestId("desk-no-league");
    expect(within(box).getByRole("link", { name: /Connect a league/ })).toHaveAttribute("href", "/connect-league");
    expect(within(box).getByRole("link", { name: /sample league/ })).toHaveAttribute("href", "/sample-league");
    expect(within(box).getByRole("link", { name: /practice season/ })).toHaveAttribute("href", "/gm-game");
  });
  it("loading and offline", () => {
    h.desk = desk({ state: "loading" });
    const { unmount } = render(<DeskPage />);
    expect(screen.getByTestId("desk-skeleton")).toBeInTheDocument();
    unmount();
    h.desk = desk({ state: "offline" });
    render(<DeskPage />);
    expect(screen.getByTestId("desk-offline")).toBeInTheDocument();
  });
  it("beginner level gets the Beginner Desk: score in plain words, three things, learn one thing", () => {
    h.level = "beginner";
    h.desk = desk({ glance: { leagues: [{ ...live, lineup: { set: false } }] } as never });
    render(<DeskPage />);
    expect(screen.getByTestId("desk-beginner")).toBeInTheDocument();
    expect(screen.getByText("You're winning")).toBeInTheDocument();
    expect(screen.getByText("57.7 to 49")).toBeInTheDocument();
    expect(screen.getByTestId("beginner-things")).toBeInTheDocument();
    expect(screen.getByTestId("beginner-learn")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    h.level = null;
  });
  it("desktop: the wide column holds scores, needs attention and trade ideas; the narrow one players on now and waivers", () => {
    h.level = null;
    h.desk = desk({
      glance: {
        leagues: [{ ...live, trade: { headline: "Trade J. Cook for C. Lamb", partner_team_name: "X" }, waiver: { player_id: "w1", name: "Brock Bowers", position: "TE", team: "LV", reason: "r" } }],
      } as never,
    });
    render(<DeskPage />);
    const cols = document.querySelectorAll(".desk-cols > .desk-col");
    expect(cols).toHaveLength(2);
    for (const id of ["league_scores", "needs_attention", "trade_ideas"]) expect(cols[0].querySelector(`[data-testid="desk-section-${id}"]`)).not.toBeNull();
    for (const id of ["players_on_now", "waiver_targets"]) expect(cols[1].querySelector(`[data-testid="desk-section-${id}"]`)).not.toBeNull();
  });
});
