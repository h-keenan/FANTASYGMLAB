import { describe, expect, it, vi } from "vitest";

import { AFTER_FULL_DASHBOARD_TIMEOUT_MS, createAfterFullGate } from "./afterFullDashboard";

function fakeClock() {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  return {
    timers,
    setTimer: (fn: () => void, ms: number) => {
      timers.set(next, { fn, ms });
      return next++;
    },
    clearTimer: (h: unknown) => void timers.delete(h as number),
    fire: () => [...timers.values()].forEach((t) => t.fn()),
  };
}

describe("createAfterFullGate", () => {
  it("opens when the full pass settles", () => {
    const onOpen = vi.fn();
    const clock = fakeClock();
    const gate = createAfterFullGate(onOpen, clock);
    gate.arm();
    expect(onOpen).not.toHaveBeenCalled();
    gate.settle();
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(gate.isOpen()).toBe(true);
    expect(clock.timers.size).toBe(0);
  });

  it("opens on error the same way (settle is called on failure too), even if never armed", () => {
    const onOpen = vi.fn();
    createAfterFullGate(onOpen).settle();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("opens on the safety timeout, 8 s by default", () => {
    const onOpen = vi.fn();
    const clock = fakeClock();
    createAfterFullGate(onOpen, clock).arm();
    expect([...clock.timers.values()][0].ms).toBe(AFTER_FULL_DASHBOARD_TIMEOUT_MS);
    expect(AFTER_FULL_DASHBOARD_TIMEOUT_MS).toBe(8000);
    clock.fire();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("never opens twice and arms only one clock", () => {
    const onOpen = vi.fn();
    const clock = fakeClock();
    const gate = createAfterFullGate(onOpen, clock);
    gate.arm();
    gate.arm();
    expect(clock.timers.size).toBe(1);
    gate.settle();
    gate.settle();
    clock.fire();
    gate.arm();
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("does not open after dispose", () => {
    const onOpen = vi.fn();
    const clock = fakeClock();
    const gate = createAfterFullGate(onOpen, clock);
    gate.arm();
    gate.dispose();
    gate.settle();
    clock.fire();
    expect(onOpen).not.toHaveBeenCalled();
  });
});
