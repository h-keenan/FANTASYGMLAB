import { describe, expect, it, vi } from "vitest";

import { createSettleStore, SETTLE_DEADLINE_MS, settleReady } from "./settle";

describe("settle store", () => {
  it("is not ready until the gate is open, its own sources answered and every reporting module answered", () => {
    const store = createSettleStore();
    expect(settleReady(store.getSnapshot(), true)).toBe(false);
    store.report("a", false);
    store.open();
    expect(settleReady(store.getSnapshot(), true)).toBe(false);
    store.report("a", true);
    expect(settleReady(store.getSnapshot(), false)).toBe(false);
    expect(settleReady(store.getSnapshot(), true)).toBe(true);
  });

  it("counts a dropped module as no longer waiting, and tells subscribers only when something changed", () => {
    const store = createSettleStore();
    const seen = vi.fn();
    store.subscribe(seen);
    store.open();
    store.report("a", false);
    store.report("a", false);
    expect(seen).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot().pending).toBe(1);
    store.drop("a");
    expect(store.getSnapshot().pending).toBe(0);
  });

  it("waits between 1.5 and 2.5 seconds at most for a slow source", () => {
    expect(SETTLE_DEADLINE_MS).toBeGreaterThanOrEqual(1500);
    expect(SETTLE_DEADLINE_MS).toBeLessThanOrEqual(2500);
  });
});
