import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SOLO_CAPS } from "@/lib/simSource";

const apiMock = vi.hoisted(() => ({
  getSimGame: vi.fn(),
  getSimGamePlayers: vi.fn(),
  sendLeagueCommand: vi.fn(),
}));
vi.mock("@/lib/api", () => ({ api: apiMock }));
const nav = vi.hoisted(() => ({ query: "", push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: nav.push }), useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("@/components/SimGameHome", () => ({ SimHomeTab: ({ ctx }: { ctx: { gameId: string } }) => <p data-testid="solo-home">{ctx.gameId}</p> }));
vi.mock("@/components/simLazy", () => ({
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
