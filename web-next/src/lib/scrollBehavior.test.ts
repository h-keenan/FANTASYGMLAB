import { afterEach, describe, expect, it, vi } from "vitest";
import { motionSafeScrollBehavior } from "./scrollBehavior";

function mockReduce(matches: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: matches && q.includes("prefers-reduced-motion"), media: q }));
}

describe("motionSafeScrollBehavior", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("is smooth by default", () => {
    mockReduce(false);
    expect(motionSafeScrollBehavior()).toBe("smooth");
  });
  it("is auto under reduced motion", () => {
    mockReduce(true);
    expect(motionSafeScrollBehavior()).toBe("auto");
  });
});
