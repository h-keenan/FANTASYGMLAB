import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getFriendsCount: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { SimHub } from "./SimHub";
import { dailyNotStarted } from "@/lib/simDailyFixtures";
import { LOBBY_AS_HOST } from "@/lib/simFriendFixtures";
import { asGauntlet } from "@/lib/simGauntlet";
import { gauntletSignup } from "@/lib/simGauntletFixtures";
import type { SimGameLite } from "@/lib/simGame";
import { EMPTY_SOURCES, type HomeSources } from "@/lib/simHomePage";
import type { LeagueSummary } from "@/lib/simLeagues";

const game = (id: string, over: Partial<SimGameLite> = {}): SimGameLite =>
  ({ id, seed: 3, engine_version: "1", settings: { teams: 12, regular_weeks: 14, playoff_weeks: 3, mode: "redraft" }, status: "in_season", current_week: 4, difficulty: "normal", grade_letter: null, event_count: 1, created_at: "2027-01-01T00:00:00Z", updated_at: `2027-01-0${(id.charCodeAt(1) % 8) + 1}T00:00:00Z`, ...over }) as SimGameLite;

const league = (over: Partial<LeagueSummary> = {}): LeagueSummary => ({
  id: "L1", name: "Gold II league", ranked: true, status: "playing", teams: 12, season_days: 17, cadence_hours: 24, people: 12, ai_seats: 0, seats_open: 0,
  opens_at: null, starts_at: null, game_time_utc: "01:00", is_member: true, team_name: "Mine", name_hidden: false, day: 3, next_due_at: null, ...over,
});

const OFF: HomeSources = { daily: { status: "off" }, gauntlet: { status: "off" }, ranked: { status: "off" }, lobbies: { status: "off" }, leagues: { status: "off" }, myLobbies: { status: "off" }, offers: {}, gaps: {}, away: {} };

function mount(over: Partial<Parameters<typeof SimHub>[0]> = {}) {
  const props = {
    games: [game("g1")],
    options: null,
    block: null,
    isPremium: true,
    managing: false,
    deletingId: null,
    creating: false,
    home: OFF,
    renderDaily: (close: () => void) => <button type="button" onClick={close}>Daily card</button>,
    onNavigate: vi.fn(),
    onManage: vi.fn(),
    onOpen: vi.fn(),
    onDelete: vi.fn().mockResolvedValue(true),
    onStart: vi.fn(),
    onCustomize: vi.fn(),
    ...over,
  } as Parameters<typeof SimHub>[0] & { onNavigate: ReturnType<typeof vi.fn>; onOpen: ReturnType<typeof vi.fn>; onDelete: ReturnType<typeof vi.fn> };
  render(<SimHub {...props} />);
  return props;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getFriendsCount.mockRejectedValue(Object.assign(new Error("off"), { status: 404 }));
});

describe("the Fantasy Sim home", () => {
  it("draws exactly the tiles that are on, for every combination of the four switches", () => {
    for (let mask = 0; mask < 16; mask++) {
      const home: HomeSources = {
        ...OFF,
        daily: mask & 1 ? { status: "on", data: dailyNotStarted as never } : OFF.daily,
        ranked: mask & 2 ? { status: "on", data: true } : OFF.ranked,
        lobbies: mask & 4 ? { status: "on", data: true } : OFF.lobbies,
        gauntlet: mask & 8 ? { status: "on", data: asGauntlet(gauntletSignup)! } : OFF.gauntlet,
      };
      const { unmount } = render(<SimHub games={[]} options={null} block={null} isPremium managing={false} deletingId={null} creating={false} home={home} onNavigate={vi.fn()} onManage={vi.fn()} onOpen={vi.fn()} onDelete={vi.fn()} onStart={vi.fn()} onCustomize={vi.fn()} />);
      const shown = ["daily", "ranked", "friends", "solo", "gauntlet"].filter((k) => screen.queryByTestId(`sim-tile-${k}`));
      const want = [mask & 1 ? "daily" : "", mask & 2 ? "ranked" : "", mask & 4 ? "friends" : "", "solo", mask & 8 ? "gauntlet" : ""].filter(Boolean);
      expect(shown, `mask ${mask}`).toEqual(want);
      unmount();
    }
  });

  it("with every switch off it is complete: Solo, the saved games and the explainer, and no placeholder boxes", () => {
    mount({ games: [game("g1"), game("g2", { status: "complete", grade_letter: "B+" })] });
    expect(screen.getByTestId("sim-tile-solo")).toBeInTheDocument();
    expect(screen.queryByTestId("sim-turn")).toBeNull();
    expect(screen.getByRole("region", { name: "Your leagues and games" })).toBeInTheDocument();
    expect(screen.getAllByTestId("sim-home-row")).toHaveLength(2);
    expect(screen.getByRole("button", { name: /What is Fantasy Sim/ })).toBeInTheDocument();
    expect(screen.queryByTestId("friends-icon")).toBeNull();
    expect(document.querySelector("[aria-busy=\"true\"]")).toBeNull();
    expect(screen.queryByText(/loading/i)).toBeNull();
  });

  it("while the reads are still out it is the same page: no tile appears before it is known", () => {
    mount({ home: EMPTY_SOURCES });
    expect(screen.getAllByTestId(/^sim-tile-/)).toHaveLength(1);
  });

  it("a saved game opens, and deleting asks in place first", async () => {
    const p = mount();
    fireEvent.click(screen.getByRole("button", { name: /Open game: Week 4 of/ }));
    expect(p.onOpen).toHaveBeenCalledWith("g1");
    // No red trash button on the row: Delete is in the row's menu, and it asks in place before it acts.
    expect(screen.queryByRole("button", { name: /^Delete game/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Game options: Week 4 of/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete game" }));
    expect(p.onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: /Delete this game\?/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(p.onDelete).toHaveBeenCalledWith("g1"));
  });

  it("an empty list says so", () => {
    mount({ games: [] });
    expect(screen.getByText("No games yet")).toBeInTheDocument();
  });

  it("Your turn is hidden when nothing waits and shows a draft or a trade offer when something does", () => {
    const { unmount } = render(<SimHub games={[game("g1")]} options={null} block={null} isPremium managing={false} deletingId={null} creating={false} home={OFF} onNavigate={vi.fn()} onManage={vi.fn()} onOpen={vi.fn()} onDelete={vi.fn()} onStart={vi.fn()} onCustomize={vi.fn()} />);
    expect(screen.queryByTestId("sim-turn")).toBeNull();
    unmount();
    const p = mount({ games: [game("d1", { status: "drafting" })] });
    const turn = screen.getByTestId("sim-turn");
    fireEvent.click(within(turn).getByRole("button", { name: /Draft/ }));
    expect(p.onOpen).toHaveBeenCalledWith("d1");
  });

  it("a trade offer opens that league's trades", () => {
    const p = mount({ games: [], home: { ...OFF, leagues: { status: "on", data: [league({ id: "F1", name: "Sunday Crew", ranked: false, kind: "friends" })] }, offers: { F1: 2 } } });
    fireEvent.click(within(screen.getByTestId("sim-turn")).getByRole("button", { name: /Review/ }));
    expect(p.onNavigate).toHaveBeenCalledWith("/sim-leagues/F1/trades");
    expect(screen.getByTestId("sim-turn")).toHaveTextContent("2 trade offers for you");
  });

  it("a lineup with a gap opens that league's lineup", () => {
    const p = mount({ games: [], home: { ...OFF, leagues: { status: "on", data: [league({ id: "F1", name: "Sunday Crew", ranked: false, kind: "friends" })] }, gaps: { F1: 2 } } });
    fireEvent.click(within(screen.getByTestId("sim-turn")).getByRole("button", { name: /Set lineup/ }));
    expect(p.onNavigate).toHaveBeenCalledWith("/sim-leagues/F1/lineup");
    expect(screen.getByTestId("sim-turn")).toHaveTextContent("2 starting spots need a player");
  });

  it("the list mixes friends, ranked and solo with a tag each, and keeps Gauntlet pools out", () => {
    const home: HomeSources = {
      ...OFF,
      leagues: { status: "on", data: [league({ id: "F1", name: "Sunday Crew", ranked: false, kind: "friends" }), league({ id: "R1", name: "Gold II league" }), league({ id: "P1", name: "Pool 37", ranked: false, kind: "gauntlet" })] },
      myLobbies: { status: "on", data: [{ ...LOBBY_AS_HOST, started: false, name: "Thursday Lights", league_id: null }] },
    };
    mount({ home });
    const rows = screen.getAllByTestId("sim-home-row").map((r) => r.textContent ?? "");
    expect(rows.some((t) => t.includes("Thursday Lights") && t.includes("Friends"))).toBe(true);
    expect(rows.some((t) => t.includes("Sunday Crew") && t.includes("Friends"))).toBe(true);
    expect(rows.some((t) => t.includes("Gold II league") && t.includes("Ranked"))).toBe(true);
    expect(rows.some((t) => t.includes("Redraft") && t.includes("Solo"))).toBe(true);
    expect(rows.some((t) => t.includes("Pool 37"))).toBe(false);
  });

  it("only a handful show until See all", () => {
    const games = Array.from({ length: 8 }, (_, i) => game(`g${i}`));
    mount({ games });
    expect(screen.getAllByTestId("sim-home-row")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "See all" }));
    expect(screen.getAllByTestId("sim-home-row")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.getAllByTestId("sim-home-row")).toHaveLength(5);
  });

  it("tiles go where they say", () => {
    const home: HomeSources = { ...OFF, ranked: { status: "on", data: true }, lobbies: { status: "on", data: true }, gauntlet: { status: "on", data: asGauntlet(gauntletSignup)! }, daily: { status: "on", data: dailyNotStarted as never } };
    const p = mount({ home });
    fireEvent.click(screen.getByTestId("sim-tile-ranked"));
    fireEvent.click(screen.getByTestId("sim-tile-friends"));
    fireEvent.click(screen.getByTestId("sim-tile-gauntlet"));
    expect(p.onNavigate.mock.calls.map((c) => c[0])).toEqual(["/sim-leagues", "/sim-lobby", "/sim-gauntlet"]);
    fireEvent.click(screen.getByTestId("sim-tile-daily"));
    expect(screen.getByRole("button", { name: "Daily card" })).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("sim-tile-solo"));
    expect(screen.getByTestId("sim-new-game-sheet")).toBeInTheDocument();
  });

  it("a full save list turns the Solo tile off and says why, with the way out", () => {
    mount({ block: "You have 1 of 1 saved games.", isPremium: false });
    expect(screen.getByTestId("sim-tile-solo")).toBeDisabled();
    expect(screen.getByTestId("new-game-block")).toHaveTextContent("1 of 1");
    expect(screen.getByRole("link", { name: "Go Pro" })).toBeInTheDocument();
  });
});
