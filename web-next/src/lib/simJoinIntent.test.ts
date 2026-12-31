import { describe, expect, it } from "vitest";

import { clearJoinIntent, hasJoinIntent, JOIN_INTENT_TTL_MS, storeJoinIntent } from "./simJoinIntent";

function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe("join intent", () => {
  it("is for one code, for one hour, until cleared", () => {
    const s = memory();
    storeJoinIntent(s, "ABC234", 1000);
    expect(hasJoinIntent(s, "ABC234", 2000)).toBe(true);
    expect(hasJoinIntent(s, "XYZ234", 2000)).toBe(false);
    expect(hasJoinIntent(s, "ABC234", 1000 + JOIN_INTENT_TTL_MS + 1)).toBe(false);
    clearJoinIntent(s);
    expect(hasJoinIntent(s, "ABC234", 2000)).toBe(false);
  });
  it("never joins on storage that is missing, broken or holds junk", () => {
    expect(hasJoinIntent(null, "ABC234")).toBe(false);
    const s = memory();
    s.setItem("fd_sim_join_intent", "not json");
    expect(hasJoinIntent(s, "ABC234")).toBe(false);
    expect(() => storeJoinIntent({ setItem: () => { throw new Error("full"); } }, "ABC234")).not.toThrow();
  });
});
