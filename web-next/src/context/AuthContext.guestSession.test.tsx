import { beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const signInAnonymously = vi.fn();

vi.mock("@/lib/analytics", () => ({ trackFeatureUse: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  readStoredSession: () => null,
  signOutHere: vi.fn(),
  supabase: {
    auth: {
      getSession: (...a: unknown[]) => getSession(...a),
      signInAnonymously: (...a: unknown[]) => signInAnonymously(...a),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  },
}));

import { startGuestSession } from "./AuthContext";

describe("startGuestSession (anonymous account churn)", () => {
  beforeEach(() => {
    getSession.mockReset();
    signInAnonymously.mockReset().mockResolvedValue({ error: null });
  });

  it("reuses the persisted session instead of minting a new anonymous user", async () => {
    getSession.mockResolvedValue({ data: { session: { user: { id: "u1", is_anonymous: true } } } });
    await expect(startGuestSession()).resolves.toEqual({ error: null });
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("creates a guest exactly once when there is no session", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    await expect(startGuestSession()).resolves.toEqual({ error: null });
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("shares one in-flight request between concurrent callers (double tap, two forms)", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    const [a, b, c] = await Promise.all([startGuestSession(), startGuestSession(), startGuestSession()]);
    expect([a, b, c]).toEqual([{ error: null }, { error: null }, { error: null }]);
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("surfaces the provider error and allows a retry afterwards", async () => {
    getSession.mockResolvedValue({ data: { session: null } });
    signInAnonymously.mockResolvedValueOnce({ error: { message: "Anonymous sign-ins are disabled" } });
    await expect(startGuestSession()).resolves.toEqual({ error: "Anonymous sign-ins are disabled" });
    await expect(startGuestSession()).resolves.toEqual({ error: null });
    expect(signInAnonymously).toHaveBeenCalledTimes(2);
  });

  it("falls back to a new guest when the stored session cannot be read", async () => {
    getSession.mockRejectedValue(new Error("storage blocked"));
    await expect(startGuestSession()).resolves.toEqual({ error: null });
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
  });
});
