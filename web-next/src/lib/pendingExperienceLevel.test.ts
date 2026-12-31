import { describe, expect, it, vi } from "vitest";

import { flushPendingExperienceLevel, parsePendingExperienceLevel, saveSetupExperienceLevel } from "./pendingExperienceLevel";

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

  it("treats a save that answers ok:false as failed and keeps the pending value", async () => {
    const d = deps({ save: vi.fn(async () => ({ ok: false })) });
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

describe("saveSetupExperienceLevel", () => {
  const make = (save: () => Promise<unknown>) => {
    const kept: string[] = [];
    let forgotten = 0;
    return { kept, forgotten: () => forgotten, deps: { save, keep: (l: string) => void kept.push(l), forget: () => void (forgotten += 1) } };
  };

  it("clears anything kept after a save that worked", async () => {
    const t = make(async () => ({ ok: true }));
    expect(await saveSetupExperienceLevel("beginner", t.deps as never)).toBe("saved");
    expect(t.kept).toEqual([]);
    expect(t.forgotten()).toBe(1);
  });

  it("keeps the answer when the save is rejected", async () => {
    const t = make(async () => Promise.reject(new Error("offline")));
    expect(await saveSetupExperienceLevel("new_to_fantasy", t.deps as never)).toBe("kept");
    expect(t.kept).toEqual(["new_to_fantasy"]);
    expect(t.forgotten()).toBe(0);
  });

  it("keeps the answer when the save answers ok:false", async () => {
    const t = make(async () => ({ ok: false }));
    expect(await saveSetupExperienceLevel("new_to_fantasy", t.deps as never)).toBe("kept");
    expect(t.kept).toEqual(["new_to_fantasy"]);
  });
});
