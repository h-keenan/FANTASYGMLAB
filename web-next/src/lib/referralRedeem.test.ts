import { describe, expect, it } from "vitest";

import { redeemPendingReferral } from "./referralRedeem";

function rig(answer: { settled?: boolean; status?: string } | Error, stored = "CODE9") {
  const state = { code: stored, calls: [] as string[] };
  return {
    state,
    deps: {
      getCode: () => state.code,
      clearCode: () => {
        state.code = "";
      },
      redeem: async (code: string) => {
        state.calls.push(code);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

describe("redeemPendingReferral", () => {
  it("forgets the code only when the server says it is settled", async () => {
    const r = rig({ settled: true, status: "counted" });
    expect(await redeemPendingReferral(r.deps, { isGuest: false })).toBe(true);
    expect(r.state.code).toBe("");
  });

  it("keeps the code for every answer that is not settled, and when the call fails", async () => {
    for (const answer of [{ settled: false, status: "no_league" }, { settled: false, status: "not_real" }, { status: "error" }, new Error("offline")]) {
      const r = rig(answer);
      expect(await redeemPendingReferral(r.deps, { isGuest: false })).toBe(false);
      expect(r.state.code).toBe("CODE9");
    }
  });

  it("asks nothing for a guest or when no code is waiting", async () => {
    const guest = rig({ settled: true });
    expect(await redeemPendingReferral(guest.deps, { isGuest: true })).toBe(false);
    expect(guest.state.calls).toEqual([]);
    const none = rig({ settled: true }, "");
    expect(await redeemPendingReferral(none.deps, { isGuest: false })).toBe(false);
    expect(none.state.calls).toEqual([]);
  });

  it("shares one request between two calls at the same moment", async () => {
    const r = rig({ settled: true });
    const [a, b] = await Promise.all([redeemPendingReferral(r.deps, { isGuest: false }), redeemPendingReferral(r.deps, { isGuest: false })]);
    expect(a && b).toBe(true);
    expect(r.state.calls).toEqual(["CODE9"]);
  });

  it("does not throw away a newer invite stored while the call was out", async () => {
    const r = rig({ settled: true });
    const redeem = r.deps.redeem;
    r.deps.redeem = async (code: string) => {
      const out = await redeem(code);
      r.state.code = "NEWER";
      return out;
    };
    await redeemPendingReferral(r.deps, { isGuest: false });
    expect(r.state.code).toBe("NEWER");
  });
});
