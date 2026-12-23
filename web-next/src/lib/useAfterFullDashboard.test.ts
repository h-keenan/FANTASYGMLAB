import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAfterFullDashboard } from "./useAfterFullDashboard";

describe("useAfterFullDashboard", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stays closed until settle, then stays open", () => {
    const { result } = renderHook(() => useAfterFullDashboard("a|Dynasty"));
    act(() => result.current.arm());
    expect(result.current.open).toBe(false);
    act(() => result.current.settle());
    expect(result.current.open).toBe(true);
    act(() => vi.advanceTimersByTime(20_000));
    expect(result.current.open).toBe(true);
  });

  it("opens after the 8 s safety timeout if the full pass stalls", () => {
    const { result } = renderHook(() => useAfterFullDashboard("a|Dynasty"));
    act(() => result.current.arm());
    act(() => vi.advanceTimersByTime(7_999));
    expect(result.current.open).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.open).toBe(true);
  });

  it("closes again for a different league or lens", () => {
    const { result, rerender } = renderHook(({ k }) => useAfterFullDashboard(k), { initialProps: { k: "a|Dynasty" } });
    act(() => result.current.settle());
    expect(result.current.open).toBe(true);
    rerender({ k: "b|Dynasty" });
    expect(result.current.open).toBe(false);
  });
});
