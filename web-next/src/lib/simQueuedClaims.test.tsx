import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { SimWaiverClaim } from "./simGame";
import { simQueuedClaimsOf, useSimQueuedClaims } from "./simQueuedClaims";

const claim = (id: string): SimWaiverClaim => ({ id, add: { id: `p-${id}` } as SimWaiverClaim["add"], drop: null, start_slot: null });

function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("simQueuedClaimsOf", () => {
  it("an older server without the key is unknown, never no claims", () => {
    expect(simQueuedClaimsOf({ items: [] })).toBeNull();
    expect(simQueuedClaimsOf(null)).toBeNull();
    expect(simQueuedClaimsOf({ queued_claims: [] })).toEqual([]);
  });
});

describe("useSimQueuedClaims", () => {
  it("lists the claims the server holds when the game opens", async () => {
    const { result } = renderHook(() => useSimQueuedClaims(async () => ({ queued_claims: [claim("a")] }), "g1", 0));
    await waitFor(() => expect(result.current[0].map((c) => c.id)).toEqual(["a"]));
  });

  it("an older server, or a failed read, keeps what is on screen", async () => {
    let mode: "old" | "fail" = "old";
    const read = async () => { if (mode === "fail") throw new Error("down"); return { items: [] }; };
    const { result, rerender } = renderHook(({ tick }) => useSimQueuedClaims(read, "g1", tick), { initialProps: { tick: 0 } });
    act(() => result.current[1]([claim("a")]));
    mode = "old";
    rerender({ tick: 1 });
    await act(async () => { await Promise.resolve(); });
    expect(result.current[0].map((c) => c.id)).toEqual(["a"]);
    mode = "fail";
    rerender({ tick: 2 });
    await act(async () => { await Promise.resolve(); });
    expect(result.current[0].map((c) => c.id)).toEqual(["a"]);
  });

  it("a late read that started before an add or cancel never undoes it", async () => {
    const slow = later<unknown>();
    const { result } = renderHook(() => useSimQueuedClaims(() => slow.promise, "g1", 0));
    act(() => result.current[1]([claim("new")]));
    await act(async () => { slow.resolve({ queued_claims: [] }); await slow.promise; });
    expect(result.current[0].map((c) => c.id)).toEqual(["new"]);
  });

  it("out-of-order reads: the older read finishing last is dropped", async () => {
    const first = later<unknown>();
    const second = later<unknown>();
    const reads = [first, second];
    let n = 0;
    const { result, rerender } = renderHook(({ tick }) => useSimQueuedClaims(() => reads[n++].promise, "g1", tick), { initialProps: { tick: 0 } });
    rerender({ tick: 1 });
    await act(async () => { second.resolve({ queued_claims: [claim("fresh")] }); await second.promise; });
    await act(async () => { first.resolve({ queued_claims: [claim("stale")] }); await first.promise; });
    expect(result.current[0].map((c) => c.id)).toEqual(["fresh"]);
  });

  it("a reset week (tick) re-reads and clears the list", async () => {
    let held = [claim("a")];
    const { result, rerender } = renderHook(({ tick }) => useSimQueuedClaims(async () => ({ queued_claims: held }), "g1", tick), { initialProps: { tick: 0 } });
    await waitFor(() => expect(result.current[0]).toHaveLength(1));
    held = [];
    rerender({ tick: 1 });
    await waitFor(() => expect(result.current[0]).toHaveLength(0));
  });

  it("does not read at all without a game", async () => {
    let calls = 0;
    renderHook(() => useSimQueuedClaims(async () => { calls += 1; return {}; }, "", 0));
    await act(async () => { await Promise.resolve(); });
    expect(calls).toBe(0);
  });
});
