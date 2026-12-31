import { describe, expect, it, vi } from "vitest";

import { SOLO_CAPS, simAnswersLater, simLeagueTrades, simTradeNamesDrops, simBase, simCapsFrom, simClaimsNote, simClaimsShort, simLeagueGameId, simLeagueIdOf, simLeagueWrites, type SimRequest } from "./simSource";

describe("which game an id names", () => {
  it("keeps a solo id as it is and addresses the solo routes", () => {
    expect(simLeagueIdOf("g-1")).toBeNull();
    expect(simBase("g-1")).toBe("/v1/sim/games/g-1");
  });
  it("addresses a shared league's own copy of the same payloads", () => {
    const id = simLeagueGameId("abc");
    expect(simLeagueIdOf(id)).toBe("abc");
    expect(simBase(id)).toBe("/v1/sim/leagues/abc/game");
  });
});

describe("capabilities", () => {
  it("a solo game can do everything", () => {
    expect(simCapsFrom(undefined)).toEqual(SOLO_CAPS);
    expect(SOLO_CAPS.can_advance && SOLO_CAPS.can_undo && SOLO_CAPS.can_skip && SOLO_CAPS.can_auto_manage).toBe(true);
  });
  it("a league reads a played week's recap on demand and a solo game is handed its own", () => {
    expect(SOLO_CAPS.can_recap).toBe(false);
    expect(SOLO_CAPS.can_review).toBe(true);
    const caps = simCapsFrom({ kind: "league", can_recap: true, can_review: true });
    expect(caps.can_recap && caps.can_review).toBe(true);
    expect(simCapsFrom({ kind: "league" }).can_recap).toBe(false);
  });
  it("a league keeps what the server said", () => {
    const caps = simCapsFrom({ kind: "league", can_advance: false, can_undo: false, can_skip: false, can_auto_manage: false, waiver_kind: "bidding" });
    expect(caps.kind).toBe("league");
    expect(caps.can_advance || caps.can_undo || caps.can_skip || caps.can_auto_manage).toBe(false);
    expect(caps.waiver_kind).toBe("bidding");
  });
  it("words the claim rule for each way a game settles them", () => {
    expect(simClaimsNote(SOLO_CAPS)).toMatch(/when you advance/);
    const league = simCapsFrom({ kind: "league", can_advance: false, waiver_kind: "bidding" });
    expect(simClaimsNote(league)).toMatch(/highest hidden bid/);
    expect(simClaimsNote({ ...league, waiver_kind: "claims", waiver_mode: "rolling" })).toMatch(/rolling order/);
    expect(simClaimsShort(league)).toBe("Settle at game time.");
    for (const text of [simClaimsNote(league), simClaimsNote(SOLO_CAPS)]) expect(text).not.toMatch(/—|–/);
  });
});

describe("a league's writes answer the way the solo routes do", () => {
  const lineup = { week: 4, slots: [{ slot: "QB", player: { id: "p1" } }], bench: [{ id: "p2" }] };
  function fake(reply: Record<string, unknown>) {
    const calls: { path: string; body?: unknown }[] = [];
    const request = vi.fn(async (path: string, init?: { jsonBody?: unknown }) => {
      calls.push({ path, body: init?.jsonBody });
      if (path.endsWith("/commands")) return reply;
      if (path.includes("/game/players")) return { queued_claims: [{ id: "c1" }] };
      return lineup;
    }) as unknown as SimRequest;
    return { request, calls };
  }

  it("sends a claim as a command with the week and its bid, then reads the queue back", async () => {
    const { request, calls } = fake({ ok: true, claim_id: "c1" });
    const out = await simLeagueWrites(request, "L1").claim({ add: "p9", drop: null, start_slot: null, bid: 12 });
    const sent = calls.find((c) => c.path.endsWith("/commands"))!.body as Record<string, unknown>;
    expect(sent).toMatchObject({ kind: "claim", add: "p9", bid: 12, expected_week: 4 });
    expect(String(sent.command_id)).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    expect(out.reason).toBe("");
    expect(out.claims).toEqual([{ id: "c1" }]);
  });

  it("turns a closed league into the solo error shape with the league's own words", async () => {
    const { request } = fake({ ok: false, reason: "week_locked" });
    const out = await simLeagueWrites(request, "L1").putLineup({ slots: [{ slot: "QB", player_id: "p1" }] });
    expect(out.reason).toBe("week_locked");
    expect(out.message).toBeTruthy();
  });

  it("hands back the whole roster after a cut", async () => {
    const { request } = fake({ ok: true });
    const out = await simLeagueWrites(request, "L1").cut("p2");
    expect(out.roster?.map((p) => p.id)).toEqual(["p1", "p2"]);
  });
});

describe("the solo trade screen from a league seat", () => {
  function fake(reply: Record<string, unknown>) {
    const calls: { path: string; method?: string; body?: Record<string, unknown> }[] = [];
    const request = vi.fn(async (path: string, init?: { method?: string; jsonBody?: unknown }) => {
      calls.push({ path, method: init?.method, body: init?.jsonBody as Record<string, unknown> | undefined });
      return path.endsWith("/game/lineup") ? { week: 4 } : reply;
    }) as unknown as SimRequest;
    return { request, calls };
  }

  it("a league answers later and names the drops; a solo game does neither", () => {
    const league = simCapsFrom({ kind: "league", can_advance: false });
    expect(simAnswersLater(league) && simTradeNamesDrops(league)).toBe(true);
    expect(simAnswersLater(SOLO_CAPS) || simTradeNamesDrops(SOLO_CAPS)).toBe(false);
  });

  it("a league that sends no trade flags has neither AI trades nor a block", () => {
    const caps = simCapsFrom({ kind: "league", can_advance: false });
    expect(caps.ai_trades || caps.block).toBe(false);
    expect(simCapsFrom({ kind: "league", ai_trades: true, block: true }).ai_trades).toBe(true);
    expect(SOLO_CAPS.ai_trades && SOLO_CAPS.block).toBe(true);
  });

  it("reads and writes the league's own preview, inbox, respond and block routes", async () => {
    const { request, calls } = fake({ ok: true });
    const t = simLeagueTrades(request, "L 1");
    await t.preview({ partner: "2", give: ["a"], get: ["b"] });
    await t.inbox();
    await t.respond("i1", "accept", { make_room: "z", make_room_to: "cut" });
    await t.block();
    await t.putBlock({ asset_id: "a", on: true, looking_for: "QB" });
    expect(calls.map((c) => `${c.method ?? "GET"} ${c.path}`)).toEqual([
      "POST /v1/sim/leagues/L%201/game/trades/preview",
      "GET /v1/sim/leagues/L%201/game/inbox",
      "POST /v1/sim/leagues/L%201/game/inbox/i1/respond",
      "GET /v1/sim/leagues/L%201/game/block",
      "PUT /v1/sim/leagues/L%201/game/block",
    ]);
    expect(calls[2].body).toMatchObject({ action: "accept", make_room: "z" });
    expect(calls[2].body).not.toHaveProperty("make_room_to");
    expect(calls[2].body?.command_id).toEqual(expect.any(String));
    expect(calls[4].body).toMatchObject({ asset_id: "a", on: true, looking_for: "QB" });
  });

  it("sends an offer to the league's offer route with the week, and answers queued, never executed", async () => {
    const { request, calls } = fake({ ok: true, reason: "", trade_id: "t1", status: "open", to_ai: true, answer_by: "2027-01-05T15:10:00Z", paused: false, answer_text: "Soon.", expires_after_week: 4 });
    const out = await simLeagueTrades(request, "L1").send({ partner: "2", give: ["a"], get: ["b"], drops: ["c"] });
    expect(calls[1].path).toBe("/v1/sim/leagues/L1/trades/offer");
    expect(calls[1].body).toMatchObject({ partner: "2", give: ["a"], get: ["b"], drops: ["c"], expected_week: 4 });
    expect(out.executed).toBe(false);
    expect(out.reason).toBe("");
    expect(out.queued).toEqual({ trade_id: "t1", status: "open", duplicate: false, to_ai: true, answer_by: "2027-01-05T15:10:00Z", paused: false, answer_text: "Soon.", expires_after_week: 4 });
  });

  it("a counter goes to the offer it answers and carries no partner", async () => {
    const { request, calls } = fake({ ok: true, reason: "", trade_id: "t2", status: "open" });
    await simLeagueTrades(request, "L1").send({ partner: "2", give: ["a"], get: ["b"], counter_of: "o 7" });
    expect(calls[1].path).toBe("/v1/sim/leagues/L1/trades/o%207/counter");
    expect(calls[1].body).not.toHaveProperty("partner");
  });

  it("turns a refusal into the envelope's reason and the league's own words", async () => {
    const { request } = fake({ ok: false, reason: "duplicate_offer" });
    const out = await simLeagueTrades(request, "L1").send({ partner: "2", give: ["a"], get: ["b"] });
    expect(out.reason).toBe("duplicate_offer");
    expect(out.message).toBe("You already made that offer this week.");
    expect(out.queued).toBeUndefined();
  });
});
