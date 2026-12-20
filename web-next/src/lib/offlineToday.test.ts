import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetAccountCaches } from "./accountCaches";
import { OFFLINE_SNAPSHOT_MAX_AGE_MS, getTodayShownAt, lastUpdatedText, setTodayShownAt, subscribeTodayShownAt } from "./offlineToday";
import { SNAPSHOT_MAX_AGE_MS, readTodaySnapshot, resetTodaySnapshotPending, writeTodaySnapshot } from "./todaySnapshot";
import type { DashboardResponse } from "./api";

const dash = { items: [] } as unknown as DashboardResponse;
const HOUR = 3_600_000;

beforeEach(() => {
  window.localStorage.clear();
  resetTodaySnapshotPending();
  setTodayShownAt(null);
});

describe("lastUpdatedText", () => {
  const now = 1_000_000_000_000;
  it("words the age", () => {
    expect(lastUpdatedText(now - 20_000, now)).toBe("Last updated just now");
    expect(lastUpdatedText(now - 12 * 60_000, now)).toBe("Last updated 12 min ago");
    expect(lastUpdatedText(now - 3 * HOUR, now)).toBe("Last updated 3 h ago");
    expect(lastUpdatedText(now - 50 * HOUR, now)).toBe("Last updated 2 d ago");
    expect(lastUpdatedText(now + 5_000, now)).toBe("Last updated just now");
  });
});

describe("offline snapshot age", () => {
  it("online reads stop at 6h; offline reads allow up to the offline limit; older reads as nothing", () => {
    const t0 = 1_000_000_000_000;
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash }, t0);
    const day = t0 + 24 * HOUR;
    expect(readTodaySnapshot("u1", "L1", "Dynasty", day)).toBeNull();
    expect(readTodaySnapshot("u1", "L1", "Dynasty", day, OFFLINE_SNAPSHOT_MAX_AGE_MS)?.at).toBe(t0);
    expect(readTodaySnapshot("u1", "L1", "Dynasty", t0 + SNAPSHOT_MAX_AGE_MS - 1)).not.toBeNull();
    expect(readTodaySnapshot("u1", "L1", "Dynasty", t0 + OFFLINE_SNAPSHOT_MAX_AGE_MS + 1, OFFLINE_SNAPSHOT_MAX_AGE_MS)).toBeNull();
  });

  it("never serves another user's copy offline", () => {
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash }, 1000);
    expect(readTodaySnapshot("u2", "L1", "Dynasty", 2000, OFFLINE_SNAPSHOT_MAX_AGE_MS)).toBeNull();
    expect(readTodaySnapshot(null, "L1", "Dynasty", 2000, OFFLINE_SNAPSHOT_MAX_AGE_MS)).toBeNull();
  });
});

describe("shown-at stamp", () => {
  it("notifies subscribers, ignores repeats and clears on the account reset", () => {
    const fn = vi.fn();
    const off = subscribeTodayShownAt(fn);
    setTodayShownAt(5);
    setTodayShownAt(5);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(getTodayShownAt()).toBe(5);
    resetAccountCaches();
    expect(getTodayShownAt()).toBeNull();
    off();
  });
});
