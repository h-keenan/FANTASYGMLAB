import { describe, expect, it } from "vitest";

import { glueFacts } from "./textGlue";

describe("glueFacts", () => {
  it("keeps short facts whole and cuts only at the separator", () => {
    const out = glueFacts("Rank 2 · W3 · 700.0 PF · 650.5 PA");
    expect(out.split(" · ")).toEqual(["Rank\u00a02", "W3", "700.0\u00a0PF", "650.5\u00a0PA"]);
  });
  it("leaves hyphens alone unless asked", () => {
    expect(glueFacts("Owner 1 · 7-1")).toBe("Owner\u00a01 · 7-1");
  });
  it("joins a record's hyphens", () => {
    expect(glueFacts("Owner 1 · 7-1", true)).toBe("Owner\u00a01 · 7-\u20601");
  });
  it("leaves a long piece able to wrap", () => {
    const long = "A very long owner name that is long";
    expect(glueFacts(`${long} · 7-1`).startsWith(long)).toBe(true);
  });
});
