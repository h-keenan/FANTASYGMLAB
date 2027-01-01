import { afterEach, describe, expect, it, vi } from "vitest";

import { loadWithRetry, openChunk, pageRefresh, warmChunks, warmNow } from "./lazyChunk";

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

describe("openChunk", () => {
  afterEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("refreshes the page once when the file is gone, and never loops", async () => {
    const run = vi.spyOn(pageRefresh, "run").mockImplementation(() => undefined);
    const load = vi.fn().mockRejectedValue(new Error("gone"));
    void openChunk(load);
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    await expect(openChunk(load)).rejects.toThrow("gone");
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("does not refresh while offline: the caller says so", async () => {
    const run = vi.spyOn(pageRefresh, "run").mockImplementation(() => undefined);
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    await expect(openChunk(vi.fn().mockRejectedValue(new Error("offline")))).rejects.toThrow("offline");
    expect(run).not.toHaveBeenCalled();
  });
});
