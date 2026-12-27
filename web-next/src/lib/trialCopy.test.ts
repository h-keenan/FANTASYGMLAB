import { describe, expect, it } from "vitest";

import { priceWithCadence, trialEndLabel } from "./trialCopy";

describe("trialCopy", () => {
  it("formats the price line from the real plan price", () => {
    expect(priceWithCadence({ price: "$3.99", cadence: "per month" })).toBe("$3.99/month");
  });
  it("labels only a future trial end", () => {
    const now = new Date("2026-10-22T12:00:00Z");
    expect(trialEndLabel("2026-10-25T12:00:00Z", now)).toBe("Trial ends Oct 25");
    expect(trialEndLabel("2026-10-20T12:00:00Z", now)).toBe("");
    expect(trialEndLabel("", now)).toBe("");
  });
});
