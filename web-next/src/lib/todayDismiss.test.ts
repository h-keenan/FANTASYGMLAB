import { afterEach, describe, expect, it, vi } from "vitest";
import {
  TODAY_MODULE_IDS,
  decideDismiss,
  dismissDrag,
  dismissModule,
  dismissedCount,
  dismissedIds,
  isDismissed,
  resetDismissedForTests,
  restoreDismissed,
  restoreLabel,
  subscribeDismissed,
} from "./todayDismiss";

afterEach(() => resetDismissedForTests());

describe("todayDismiss store", () => {
  it("dismisses, counts and restores per league", () => {
    dismissModule("L1", "hero");
    dismissModule("L1", "hero");
    dismissModule("L1", "matchup");
    dismissModule("L2", "hero");
    expect(dismissedCount("L1")).toBe(2);
    expect(isDismissed("L1", "matchup")).toBe(true);
    expect(isDismissed("L2", "matchup")).toBe(false);
    restoreDismissed("L1");
    expect(dismissedCount("L1")).toBe(0);
    expect(dismissedCount("L2")).toBe(1);
  });

  it("keeps a stable snapshot until something changes and notifies subscribers", () => {
    const a = dismissedIds("L1");
    expect(dismissedIds("L1")).toBe(a);
    const fn = vi.fn();
    const off = subscribeDismissed(fn);
    dismissModule("L1", "also");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(dismissedIds("L1")).not.toBe(a);
    restoreDismissed("L1");
    restoreDismissed("L1");
    expect(fn).toHaveBeenCalledTimes(2);
    off();
    dismissModule("L1", "also");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("never touches browser storage", () => {
    const set = vi.spyOn(Storage.prototype, "setItem");
    dismissModule("L1", "hero");
    restoreDismissed("L1");
    expect(set).not.toHaveBeenCalled();
    expect(document.cookie).toBe("");
    set.mockRestore();
  });

  it("labels the restore line and lists only dismissable modules", () => {
    expect(restoreLabel(0)).toBeNull();
    expect(restoreLabel(3)).toBe("Show 3 dismissed");
    expect(TODAY_MODULE_IDS).toContain("hero");
  });
});

describe("decideDismiss", () => {
  it("dismisses on a far or fast clearly horizontal left swipe", () => {
    expect(decideDismiss(-120, 4, 0)).toBe(true);
    expect(decideDismiss(-40, 2, -0.8)).toBe(true);
  });
  it("ignores short, rightward and vertical-ish movement", () => {
    expect(decideDismiss(-30, 2, -0.1)).toBe(false);
    expect(decideDismiss(120, 0, 1)).toBe(false);
    expect(decideDismiss(-100, 90, -1)).toBe(false);
  });
  it("only follows the finger leftward", () => {
    expect(dismissDrag(40)).toBe(0);
    expect(dismissDrag(-40)).toBe(-40);
  });
});
