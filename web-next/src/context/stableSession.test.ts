import type { Session } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { stableSession } from "./AuthContext";

const make = (over: Partial<Session["user"]> = {}, token = "t1"): Session =>
  ({ access_token: token, refresh_token: "r", expires_in: 3600, token_type: "bearer", user: { id: "u1", email: "a@b.c", updated_at: "2026-01-01", user_metadata: {}, app_metadata: {}, identities: [{}], ...over } }) as unknown as Session;

describe("stableSession", () => {
  it("keeps the previous object for a re-emitted or token-refreshed session of the same account", () => {
    const prev = make();
    expect(stableSession(prev, make())).toBe(prev);
    expect(stableSession(prev, make({}, "t2"))).toBe(prev);
  });

  it("takes the new object when the account or profile really changed", () => {
    const prev = make();
    const other = make({ id: "u2" });
    expect(stableSession(prev, other)).toBe(other);
    const updated = make({ updated_at: "2026-02-01" });
    expect(stableSession(prev, updated)).toBe(updated);
    const anon = make({ is_anonymous: true } as never);
    expect(stableSession(prev, anon)).toBe(anon);
    const linked = make({ identities: [{}, {}] } as never);
    expect(stableSession(prev, linked)).toBe(linked);
  });

  it("passes sign-in and sign-out through", () => {
    const s = make();
    expect(stableSession(null, s)).toBe(s);
    expect(stableSession(s, null)).toBeNull();
  });
});
