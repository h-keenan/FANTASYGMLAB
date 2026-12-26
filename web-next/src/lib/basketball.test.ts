import { describe, expect, it } from "vitest";

import {
  BASKETBALL_PATHS,
  basketballData,
  basketballPickIsFinal,
  createBasketballClient,
  isBasketballFailure,
  isBasketballUnavailable,
  type BasketballPick,
  type BasketballRequestInit,
  type BasketballWeek,
} from "./basketball";

function recorder(reply: unknown) {
  const calls: { path: string; init?: BasketballRequestInit }[] = [];
  const request = (async (path: string, init?: BasketballRequestInit) => {
    calls.push({ path, init });
    return reply;
  }) as never;
  return { calls, client: createBasketballClient(request) };
}

describe("basketball client", () => {
  it("reads the week with a plain GET", async () => {
    const { calls, client } = recorder({ ok: true, reason: "", picks: [] });
    await client.getWeek();
    expect(calls).toEqual([{ path: BASKETBALL_PATHS.week, init: undefined }]);
  });
  it("changes and keeps picks through one route with an action", async () => {
    const { calls, client } = recorder({});
    await client.changePick("p1", "g1");
    await client.keepPick("p1");
    expect(calls[0].init).toEqual({ method: "POST", jsonBody: { player_id: "p1", game_id: "g1", action: "change" } });
    expect(calls[1].init).toEqual({ method: "POST", jsonBody: { player_id: "p1", action: "keep" } });
  });
  it("reads and saves the squad", async () => {
    const { calls, client } = recorder({});
    await client.getSquad();
    await client.saveSquad(["a", "b"]);
    expect(calls[1]).toEqual({ path: BASKETBALL_PATHS.squad, init: { method: "PUT", jsonBody: { player_ids: ["a", "b"] } } });
  });
});

describe("basketball response guards", () => {
  it("recognises the flag-off body, failures and data", () => {
    expect(isBasketballUnavailable({ ok: false, reason: "not_available" })).toBe(true);
    expect(isBasketballUnavailable({ ok: true, reason: "", picks: [] })).toBe(false);
    expect(isBasketballFailure({ ok: false, code: "pick_locked", reason: "pick_locked", error: "x" })).toBe(true);
    expect(isBasketballFailure(null)).toBe(false);
    const week: BasketballWeek = { ok: true, reason: "", picks: [] };
    expect(basketballData(week)).toBe(week);
    expect(basketballData({ ok: false, reason: "not_available" })).toBeNull();
  });
  it("treats locked and settled picks as final", () => {
    const states: BasketballPick["state"][] = ["open", "locked", "voided", "settled", "no_pick", "no_game"];
    expect(states.filter((state) => basketballPickIsFinal({ state }))).toEqual(["locked", "settled"]);
  });
  it("types carry counts as data, never a fixed squad or team count", () => {
    const week: BasketballWeek = { ok: true, reason: "", squad_size: 7, picks: [] };
    expect(week.squad_size).toBe(7);
  });
});
