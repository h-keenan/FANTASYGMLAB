import { describe, expect, it } from "vitest";

import { draftCenterNotReady } from "./draftCenterReason";

describe("draftCenterNotReady", () => {
  it("is true for a reason on an unlocked answer", () => {
    expect(draftCenterNotReady({ reason: "no_rankings_data" })).toBe(true);
    expect(draftCenterNotReady({ reason: "no_player_data", is_premium: true })).toBe(true);
  });
  it("is false for a normal board and for the Pro lock", () => {
    expect(draftCenterNotReady({ reason: "" })).toBe(false);
    expect(draftCenterNotReady({})).toBe(false);
    expect(draftCenterNotReady({ reason: "premium_required", is_premium: false })).toBe(false);
  });
});
