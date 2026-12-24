import { describe, expect, it, vi } from "vitest";

import { flushPendingExperienceLevel, parsePendingExperienceLevel } from "./pendingExperienceLevel";

function deps(over: Partial<Parameters<typeof flushPendingExperienceLevel>[0]> & { pending?: unknown } = {}) {
  const { pending, ...rest } = over;
  const pendingValue = "pending" in over ? pending : "beginner";
  return {
    serverLevel: null as unknown,
    read: vi.fn(() => pendingValue),
    clear: vi.fn(),
    save: vi.fn(async () => ({ ok: true })),
    ...rest,
  };
}

describe("flushPendingExperienceLevel", () => {
  it("saves a pending level for an unanswered account, then clears it", async () => {
    const d = deps();
    expect(await flushPendingExperienceLevel(d)).toEqual({ status: "saved", level: "beginner" });
    expect(d.save).toHaveBeenCalledWith("beginner");
    expect(d.clear).toHaveBeenCalledTimes(1);
  });

  it("does nothing when nothing is pending or the value is junk", async () => {
    for (const pending of [null, undefined, "", "veteran"]) {
      const d = deps({ pending });
      expect(await flushPendingExperienceLevel(d)).toEqual({ status: "none" });
      expect(d.save).not.toHaveBeenCalled();
    }
  });

  it("never overwrites a level the server already has, and drops the pending value", async () => {
    const d = deps({ serverLevel: "advanced" });
    expect(await flushPendingExperienceLevel(d)).toEqual({ status: "kept_server" });
    expect(d.save).not.toHaveBeenCalled();
    expect(d.clear).toHaveBeenCalledTimes(1);
  });

  it("keeps the pending value when the save fails", async () => {
    const d = deps({ save: vi.fn(async () => Promise.reject(new Error("offline"))) });
    expect(await flushPendingExperienceLevel(d)).toEqual({ status: "failed" });
    expect(d.clear).not.toHaveBeenCalled();
  });

  it("treats an unreadable store as nothing pending", async () => {
    const d = deps({ read: vi.fn(() => { throw new Error("denied"); }) });
    expect(await flushPendingExperienceLevel(d)).toEqual({ status: "none" });
  });
});

describe("parsePendingExperienceLevel", () => {
  it("accepts only the three levels", () => {
    expect(parsePendingExperienceLevel("new_to_fantasy")).toBe("new_to_fantasy");
    expect(parsePendingExperienceLevel("x")).toBeNull();
  });
});
