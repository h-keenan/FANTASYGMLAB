import { afterEach, describe, expect, it, vi } from "vitest";

import { loadWithRetry, warmChunks, warmNow } from "./lazyChunk";

afterEach(() => vi.useRealTimers());

describe("loadWithRetry", () => {
  it("asks again once after a failed download, then gives the result", async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("chunk");
    const done = loadWithRetry(load)();
    await vi.advanceTimersByTimeAsync(500);
    await expect(done).resolves.toBe("chunk");
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("lets a second failure through so the error screen can offer Try again", async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockRejectedValue(new Error("gone"));
    const done = loadWithRetry(load)();
    const settled = expect(done).rejects.toThrow("gone");
    await vi.advanceTimersByTimeAsync(500);
    await settled;
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("warming", () => {
  it("warmNow starts every load and ignores a failure", async () => {
    const ok = vi.fn().mockResolvedValue(1);
    const bad = vi.fn().mockRejectedValue(new Error("x"));
    warmNow(bad, ok);
    expect(ok).toHaveBeenCalled();
    expect(bad).toHaveBeenCalled();
  });

  it("warmChunks waits for first paint to settle and can be cancelled", () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValue(1);
    const cancel = warmChunks(load);
    expect(load).not.toHaveBeenCalled();
    cancel();
    vi.advanceTimersByTime(10_000);
    expect(load).not.toHaveBeenCalled();
    warmChunks(load);
    vi.advanceTimersByTime(10_000);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
