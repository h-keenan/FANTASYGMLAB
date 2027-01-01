import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SOLO_CAPS } from "@/lib/simSource";

const apiMock = vi.hoisted(() => ({
  getSimGame: vi.fn(),
  getSimGameRecap: vi.fn(),
  getSimGamePlayers: vi.fn(),
  sendLeagueCommand: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));
const nav = vi.hoisted(() => ({ query: "", push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }), useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@/components/SimGameHome", () => ({ SimHomeTab: ({ ctx }: { ctx: { gameId: string } }) => <p data-testid="solo-home">{ctx.gameId}</p> }));
vi.mock("@/components/simLazy", () => ({
  SimFinalView: ({ ctx }: { ctx: { gameId: string } }) => <p data-testid="solo-final">{ctx.gameId}</p>,
  SimWeekRecapStory: ({ recap, onClose }: { recap: { week: number }; onClose: () => void }) => <button data-testid="solo-recap" onClick={onClose}>{`story ${recap.week}`}</button>,
  SimPickSheet: () => null,
  SimPlayerSheet: () => null,
  SimPlayersTab: () => <p data-testid="solo-players" />,
  SimLeagueTab: ({ ctx }: { ctx: { gameId: string } }) => <p data-testid="solo-league">{ctx.gameId}</p>,
  SimTeamSheet: () => null,
  SimBlockToggle: () => null,
  SimLeagueTradesPeople: () => <p data-testid="people-trades" />,
  SimTradesTab: ({ ctx, seed }: { ctx: { gameId: string }; seed: unknown }) => <p data-testid="solo-trades" data-seed={JSON.stringify(seed)}>{ctx.gameId}</p>,
  SimTeamTab: ({ ctx }: { ctx: { caps: { can_advance: boolean } } }) => <p data-testid="solo-team">{String(ctx.caps.can_advance)}</p>,
}));

import { SimLeagueScreens, SimLeagueTradesPage, leagueTabPath } from "./SimLeagueGame";

const GAME = { id: "L1", status: "in_season", week: 3, settings: { start_year: 2027 }, you: { team_id: "t1", name: "Ann FC" } };
const LEAGUE_CAPS = { ...SOLO_CAPS, kind: "league", can_advance: false, can_undo: false, can_skip: false, can_auto_manage: false, next_game_at: new Date(Date.now() + 3_600_000).toISOString(), commands_close_at: null };

beforeEach(() => {
  nav.query = "";
  apiMock.getSimGame.mockReset();
  apiMock.getSimGamePlayers.mockResolvedValue({ queued_claims: [] });
});

describe("a shared league on the solo screens", () => {
  it("draws the solo Home for the league's game id, with the next game where Advance would be", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: LEAGUE_CAPS });
    render(<SimLeagueScreens id="L1" screen="home" fallback={<p>classic</p>} />);
    expect(await screen.findByTestId("solo-home")).toHaveTextContent("league:L1");
    expect(apiMock.getSimGame).toHaveBeenCalledWith("league:L1");
    expect(screen.getByTestId("league-clock")).toHaveTextContent("Next game:");
    expect(screen.queryByText("classic")).toBeNull();
  });

  it("hands the Team screen the league's capabilities, so it never offers Advance", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: LEAGUE_CAPS });
    render(<SimLeagueScreens id="L1" screen="team" fallback={<p>classic</p>} />);
    expect(await screen.findByTestId("solo-team")).toHaveTextContent("false");
  });

  it("keeps today's page for a league the solo screens cannot show", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, reason: "not_available" });
    render(<SimLeagueScreens id="L1" screen="home" fallback={<p>classic</p>} />);
    expect(await screen.findByText("classic")).toBeInTheDocument();
    expect(screen.queryByTestId("solo-home")).toBeNull();
  });

  it("says so, with Try again, when the league cannot be read", async () => {
    apiMock.getSimGame.mockRejectedValue(new Error("offline"));
    render(<SimLeagueScreens id="L1" screen="players" fallback={<p>classic</p>} />);
    expect(await screen.findByText("Could not load your league. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("tells a person an AI GM is playing their seat and offers it back", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: { ...LEAGUE_CAPS, seat_mode: "autopilot" } });
    render(<SimLeagueScreens id="L1" screen="home" fallback={<p>classic</p>} />);
    expect(await screen.findByTestId("ai-seat")).toBeInTheDocument();
  });

  it("draws the solo league tab on its own page, with the title League", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: LEAGUE_CAPS });
    render(<SimLeagueScreens id="L1" screen="league" shell fallback={<p>classic</p>} />);
    expect(await screen.findByTestId("solo-league")).toHaveTextContent("league:L1");
    expect(screen.getByRole("heading", { name: "League" })).toBeInTheDocument();
  });

  it("opens the solo recap story for the last played week from the member's own seat", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: { ...GAME, settings: { start_year: 2027, regular_weeks: 14, playoff_weeks: 3 } }, capabilities: { ...LEAGUE_CAPS, can_recap: true, can_review: true } });
    apiMock.getSimGameRecap.mockResolvedValue({ ok: true, recap: { week: 2, kind: "regular" } });
    render(<SimLeagueScreens id="L1" screen="home" fallback={<p>classic</p>} />);
    fireEvent.click(await screen.findByRole("button", { name: "Week 2 recap" }));
    expect(await screen.findByTestId("solo-recap")).toHaveTextContent("story 2");
    expect(apiMock.getSimGameRecap).toHaveBeenCalledWith("league:L1", 2);
    fireEvent.click(screen.getByTestId("solo-recap"));
    expect(screen.queryByTestId("solo-recap")).toBeNull();
  });

  it("says so, with Try again, when the recap cannot be read, and offers no recap before a game was played", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: { ...GAME, settings: { start_year: 2027, regular_weeks: 14, playoff_weeks: 3 } }, capabilities: { ...LEAGUE_CAPS, can_recap: true } });
    apiMock.getSimGameRecap.mockResolvedValue({ ok: true, reason: "no_recap", recap: null });
    render(<SimLeagueScreens id="L1" screen="home" fallback={<p>classic</p>} />);
    fireEvent.click(await screen.findByRole("button", { name: "Week 2 recap" }));
    expect(await screen.findByText("Could not load the recap. Try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    cleanup();
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: { ...GAME, week: 1, settings: { start_year: 2027, regular_weeks: 14, playoff_weeks: 3 } }, capabilities: { ...LEAGUE_CAPS, can_recap: true } });
    render(<SimLeagueScreens id="L1" screen="home" fallback={<p>classic</p>} />);
    await screen.findByTestId("solo-home");
    expect(screen.queryByRole("button", { name: /recap/ })).toBeNull();
  });

  it("offers no recap button where the capability is off", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: LEAGUE_CAPS });
    render(<SimLeagueScreens id="L1" screen="home" fallback={<p>classic</p>} />);
    await screen.findByTestId("solo-home");
    expect(screen.queryByRole("button", { name: /recap/ })).toBeNull();
  });

  it("draws the solo final page for a finished league, and keeps the league's own page while it is still playing", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: { ...GAME, status: "complete" }, capabilities: { ...LEAGUE_CAPS, can_review: true } });
    render(<SimLeagueScreens id="L1" screen="season" fallback={<p>classic</p>} />);
    expect(await screen.findByTestId("solo-final")).toHaveTextContent("league:L1");
    cleanup();
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: { ...LEAGUE_CAPS, can_review: true } });
    render(<SimLeagueScreens id="L1" screen="season" fallback={<p>classic</p>} />);
    expect(await screen.findByText("classic")).toBeInTheDocument();
    expect(screen.queryByTestId("solo-final")).toBeNull();
    await waitFor(() => expect(apiMock.getSimGame).toHaveBeenCalledTimes(2));
  });

  it("sends every solo tab to a page the league has", () => {
    expect(leagueTabPath("L 1", "league")).toBe("/sim-leagues/L%201/league");
    expect(leagueTabPath("L1", "team")).toBe("/sim-leagues/L1/lineup");
    expect(leagueTabPath("L1", "players")).toBe("/sim-leagues/L1/players");
    expect(leagueTabPath("L1", "trades")).toBe("/sim-leagues/L1/trades");
    expect(leagueTabPath("L1", "home")).toBe("/sim-leagues/L1");
    expect(leagueTabPath("L1", "more")).toBe("/sim-leagues/L1");
  });

  it("draws the solo trades screen for the league's game id", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: LEAGUE_CAPS });
    render(<SimLeagueTradesPage id="L1" />);
    expect(await screen.findByTestId("solo-trades")).toHaveTextContent("league:L1");
    expect(screen.getByTestId("solo-trades").getAttribute("data-seed")).toBe("null");
  });

  it("hands the trades screen the partner and player a link preselected", async () => {
    nav.query = "partner=7&get=p9";
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: LEAGUE_CAPS });
    render(<SimLeagueTradesPage id="L1" />);
    const el = await screen.findByTestId("solo-trades");
    expect(JSON.parse(el.getAttribute("data-seed") ?? "null")).toEqual({ partner: "7", get: "p9" });
  });

  it("keeps the people-only trades page for a league on real players", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, reason: "not_available" });
    render(<SimLeagueTradesPage id="L1" />);
    expect(await screen.findByTestId("people-trades")).toBeInTheDocument();
    expect(screen.queryByTestId("solo-trades")).toBeNull();
  });
});

describe("My team settings visibility", () => {
  const SETTINGS = { ai_cover: { on: true, by_commissioner: false }, ai_trades: { on: true, by_commissioner: false }, best_lineup: { on: true, by_commissioner: false }, ai_running: false };

  it("draws the card on the team page while the league sends the settings", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: { ...LEAGUE_CAPS, my_settings: SETTINGS } });
    render(<SimLeagueScreens id="L1" screen="team" fallback={<p>classic</p>} />);
    expect(await screen.findByTestId("my-team-settings")).toBeInTheDocument();
  });

  it("does not draw it when the league sends none (a finished league, or a game that is not a friends league)", async () => {
    apiMock.getSimGame.mockResolvedValue({ ok: true, game: GAME, capabilities: LEAGUE_CAPS });
    render(<SimLeagueScreens id="L1" screen="team" fallback={<p>classic</p>} />);
    expect(await screen.findByTestId("solo-team")).toBeInTheDocument();
    expect(screen.queryByTestId("my-team-settings")).toBeNull();
  });
});
