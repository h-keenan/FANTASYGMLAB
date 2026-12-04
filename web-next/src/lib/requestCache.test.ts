import { beforeEach, describe, expect, it } from "vitest";

import { clearRequestCache, coalesceRead, hasTabSnapshot, isCacheablePath, isTabPath, REFERENCE_TTL_MS, TAB_FRESH_MS, TAB_STALE_MS } from "./requestCache";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("requestCache", () => {
  beforeEach(() => clearRequestCache());

  it("sends one request for concurrent identical reads and hands each caller its own copy", async () => {
    const d = deferred<{ rows: number[] }>();
    let calls = 0;
    const load = () => {
      calls += 1;
      return d.promise;
    };
    const a = coalesceRead("k", false, load);
    const b = coalesceRead("k", false, load);
    d.resolve({ rows: [1, 2] });
    const [ra, rb] = await Promise.all([a, b]);
    expect(calls).toBe(1);
    expect(ra).toEqual({ rows: [1, 2] });
    expect(rb).toEqual({ rows: [1, 2] });
    expect(ra).not.toBe(rb);
  });

  it("does not reuse a result for non-reusable keys once the request has settled", async () => {
    let calls = 0;
    const load = async () => ++calls;
    expect(await coalesceRead("k", false, load)).toBe(1);
    expect(await coalesceRead("k", false, load)).toBe(2);
  });

  it("reuses a reference read inside the TTL, with a fresh copy each time, and reloads after it", async () => {
    let calls = 0;
    let clock = 1_000;
    const now = () => clock;
    const load = async () => ({ n: ++calls });
    const first = await coalesceRead("r", true, load, now);
    first.n = 99; // a consumer mutating its copy must not poison the cache
    clock += REFERENCE_TTL_MS - 1;
    expect(await coalesceRead("r", true, load, now)).toEqual({ n: 1 });
    clock += 2;
    expect(await coalesceRead("r", true, load, now)).toEqual({ n: 2 });
    expect(calls).toBe(2);
  });

  it("drops reused reads when a write clears the cache, including one already in flight", async () => {
    let calls = 0;
    const load = async () => ++calls;
    await coalesceRead("r", true, load);
    clearRequestCache();
    expect(await coalesceRead("r", true, load)).toBe(2);

    const d = deferred<number>();
    const slow = coalesceRead("s", true, () => d.promise);
    clearRequestCache();
    d.resolve(7);
    await slow;
    expect(await coalesceRead("s", true, async () => 8)).toBe(8);
  });

  it("does not cache failures and lets the next caller retry", async () => {
    const d = deferred<number>();
    const a = coalesceRead("e", true, () => d.promise);
    d.reject(new Error("boom"));
    await expect(a).rejects.toThrow("boom");
    expect(await coalesceRead("e", true, async () => 5)).toBe(5);
  });

  it("only allowlists league reference reads", () => {
    expect(isCacheablePath("/v1/leagues/123/rankings?lens=Dynasty&limit=300")).toBe(true);
    expect(isCacheablePath("/v1/leagues/123/draft-picks?lens=Dynasty")).toBe(true);
    expect(isCacheablePath("/v1/leagues/123/rosters")).toBe(true);
    expect(isCacheablePath("/v1/leagues/123/trade-ideas/multi?lens=Dynasty")).toBe(true);
    expect(isCacheablePath("/v1/players/value-signals")).toBe(true);
    expect(isCacheablePath("/v1/leagues/123/trade-ideas/multi/extra")).toBe(false);
    expect(isCacheablePath("/v1/leagues/123/idp/values?include_below=true")).toBe(true);
    expect(isCacheablePath("/v1/leagues/123/dashboard")).toBe(false);
    expect(isCacheablePath("/v1/me")).toBe(false);
    expect(isCacheablePath("/v1/leagues/123/waivers")).toBe(false);
  });

  it("reuses the Fantasy Sim Home and lineup reads that opening a game starts early, and nothing else under /v1/sim", () => {
    const id = "11111111-1111-1111-1111-111111111111";
    expect(isCacheablePath(`/v1/sim/games/${id}/home`)).toBe(true);
    expect(isCacheablePath(`/v1/sim/games/${id}/lineup`)).toBe(true);
    expect(isCacheablePath(`/v1/sim/games/${id}`)).toBe(false);
    expect(isCacheablePath(`/v1/sim/games/${id}/players`)).toBe(false);
  });
});


describe("requestCache tab stale-while-revalidate", () => {
  beforeEach(() => clearRequestCache());
  const swr = { enabled: true };

  it("recognises only the four league tab reads", () => {
    expect(isTabPath("/v1/leagues/1/dashboard?lens=Dynasty")).toBe(true);
    expect(isTabPath("/v1/leagues/1/my-team?lens=Dynasty")).toBe(true);
    expect(isTabPath("/v1/leagues/1/matchup?lens=Dynasty")).toBe(true);
    expect(isTabPath("/v1/leagues/1/waivers?lens=Dynasty&limit=150")).toBe(true);
    expect(isTabPath("/v1/leagues/1/dashboard?lens=Dynasty&defer_trade_ideas=true")).toBe(false);
    expect(isTabPath("/v1/leagues/1/matchup/what-if")).toBe(false);
    expect(isTabPath("/v1/leagues/1/rankings")).toBe(false);
  });

  it("serves a fresh copy with no request, and a stale copy at once while one background request refreshes it", async () => {
    let clock = 0;
    const now = () => clock;
    let calls = 0;
    const load = async () => ({ n: ++calls });
    expect(await coalesceRead("k", false, load, now, swr)).toEqual({ n: 1 });
    clock = TAB_FRESH_MS - 1;
    expect(await coalesceRead("k", false, load, now, swr)).toEqual({ n: 1 });
    expect(calls).toBe(1);
    clock = TAB_FRESH_MS + 1;
    expect(await coalesceRead("k", false, load, now, swr)).toEqual({ n: 1 }); // stale, answered at once
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toBe(2); // exactly one revalidation
    clock = TAB_FRESH_MS + 2;
    expect(await coalesceRead("k", false, load, now, swr)).toEqual({ n: 2 }); // the refreshed copy
  });

  it("refetches once the copy is too old, and never serves a live payload from the store", async () => {
    let clock = 0;
    const now = () => clock;
    let calls = 0;
    await coalesceRead("old", false, async () => ({ n: ++calls }), now, swr);
    clock = TAB_STALE_MS + 1;
    expect(await coalesceRead("old", false, async () => ({ n: ++calls }), now, swr)).toEqual({ n: 2 });

    let liveCalls = 0;
    await coalesceRead("live", false, async () => ({ live: true, n: ++liveCalls }), now, swr);
    expect(hasTabSnapshot("live", now)).toBe(false);
    expect(await coalesceRead("live", false, async () => ({ live: true, n: ++liveCalls }), now, swr)).toEqual({ live: true, n: 2 });
  });

  it("fresh bypasses the stored copy, a write clears the store, and callers never share an object", async () => {
    let calls = 0;
    const load = async () => ({ rows: [++calls] });
    const a = await coalesceRead("k", false, load, Date.now, swr);
    a.rows.push(99);
    expect((await coalesceRead("k", false, load, Date.now, swr)).rows).toEqual([1]);
    expect((await coalesceRead("k", false, load, Date.now, { enabled: true, fresh: true })).rows).toEqual([2]);
    clearRequestCache();
    expect(hasTabSnapshot("k")).toBe(false);
    expect((await coalesceRead("k", false, load, Date.now, swr)).rows).toEqual([3]);
  });

  it("never reuses a gate answer (reason set): the Team tab must not replay the draft-phase lineup read after Start season", async () => {
    // The action bar reads /lineup while the Start season write is still running, so the server answers wrong_phase.
    let phase: "draft" | "season" = "draft";
    let calls = 0;
    const load = async () => {
      calls += 1;
      return phase === "draft" ? { ok: true, reason: "wrong_phase", phase: "draft" } : { ok: true, reason: "", slots: [1] };
    };
    const during = await coalesceRead("lineup", true, load);
    expect(during.reason).toBe("wrong_phase");
    phase = "season";
    const after = await coalesceRead("lineup", true, load);
    expect(after).toEqual({ ok: true, reason: "", slots: [1] });
    expect(calls).toBe(2);
    // a real answer is still reused
    await coalesceRead("lineup", true, load);
    expect(calls).toBe(2);
  });
});
