import { describe, expect, it } from "vitest";

import { gameViews } from "./deskView";
import { findGameView, gameHref, gameSections, nflTeamName, parseGameRef } from "./nflGames";

const game = (over: Record<string, unknown>) => ({ game_id: "2026_17_NE_BUF", away: "NE", home: "BUF", state: "before", kickoff_at: "2026-12-27T18:00:00Z", ...over });

describe("game links", () => {
  it("uses the server id when there is one, else the two teams", () => {
    expect(gameHref({ id: "2026_17_NE_BUF", away: "NE", home: "BUF" })).toBe("/nfl-games/2026_17_NE_BUF");
    expect(gameHref({ id: "legacy_NE_BUF", away: "NE", home: "BUF" })).toBe("/nfl-games/NE-BUF");
    expect(gameHref({ away: "ne", home: "buf" })).toBe("/nfl-games/NE-BUF");
  });

  it("reads both forms back and refuses anything else", () => {
    expect(parseGameRef("2026_17_NE_BUF")).toEqual({ id: "2026_17_NE_BUF", away: "NE", home: "BUF" });
    expect(parseGameRef("ne-buf")).toEqual({ id: null, away: "NE", home: "BUF" });
    expect(parseGameRef("../etc")).toBeNull();
    expect(parseGameRef("%E0%A4%A")).toBeNull();
    expect(parseGameRef("")).toBeNull();
  });

  it("finds a game by id, or by its teams when the feeds spell them differently", () => {
    const views = gameViews({ games: [game({ away: "JAX", game_id: "2026_17_JAX_BUF", home: "BUF" })] } as never, null, Date.now());
    expect(findGameView(views, { id: "2026_17_JAX_BUF", away: "JAX", home: "BUF" })?.away).toBe("JAX");
    expect(findGameView(views, { id: null, away: "JAC", home: "BUF" })?.away).toBe("JAX");
    expect(findGameView(views, { id: null, away: "BUF", home: "JAX" })).toBeNull();
  });
});

describe("games list", () => {
  it("groups live, coming up and final, leaving empty groups out", () => {
    const views = gameViews(
      { games: [game({ game_id: "2026_17_A_B", away: "A", home: "B", state: "final" }), game({ game_id: "2026_17_C_D", away: "C", home: "D", state: "live" }), game({ game_id: "2026_17_E_F", away: "E", home: "F" })] } as never,
      null,
      Date.now(),
    );
    expect(gameSections(views).map((s) => [s.key, s.games.length])).toEqual([["live", 1], ["upcoming", 1], ["final", 1]]);
    expect(gameSections([])).toEqual([]);
  });

  it("names a team by its nickname and falls back to the code", () => {
    expect(nflTeamName("BUF")).toBe("Bills");
    expect(nflTeamName("ZZZ")).toBe("ZZZ");
  });
});
