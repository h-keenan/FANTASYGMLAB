import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./supabase", () => ({ supabase: { auth: { getSession: vi.fn() } } }));
vi.mock("./analytics", () => ({ trackClientError: vi.fn(), trackFeatureUse: vi.fn() }));

import { api } from "./api";

describe("previewFriendLeague", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("ends as a network reason when the connection stalls, so the page can offer a retry", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })),
    );
    const pending = api.previewFriendLeague("ABC123");
    await vi.advanceTimersByTimeAsync(8_001);
    await expect(pending).resolves.toEqual({ ok: false, reason: "network" });
  });

  it("treats a body that is not JSON as a network reason", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>bad gateway</html>", { status: 502 })));
    await expect(api.previewFriendLeague("ABC123")).resolves.toEqual({ ok: false, reason: "network" });
  });
});
