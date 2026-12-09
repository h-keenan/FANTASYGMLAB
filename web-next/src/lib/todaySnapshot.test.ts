import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  SNAPSHOT_KEY_BASE,
  SNAPSHOT_MAX_AGE_MS,
  SNAPSHOT_MAX_BYTES,
  SNAPSHOT_MAX_ENTRIES,
  clearTodaySnapshot,
  readTodaySnapshot,
  resetTodaySnapshotPending,
  writeTodaySnapshot,
} from "./todaySnapshot";
import { isAccountPurgeKey } from "./accountScope";
import { purgeAccountStorage } from "./userStorage";
import type { DashboardResponse, MatchupResponse } from "./api";

const dash = (marker = "a") => ({ items: [], marker }) as unknown as DashboardResponse;
const matchup = (marker = "m") => ({ ok: true, marker }) as unknown as MatchupResponse;

beforeEach(() => {
  window.localStorage.clear();
  resetTodaySnapshotPending();
  vi.restoreAllMocks();
});

describe("todaySnapshot", () => {
  it("round-trips a dashboard body with its sibling reads, per user + league + lens", () => {
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() });
    writeTodaySnapshot("u1", "L1", "Dynasty", { matchup: matchup() });
    const snap = readTodaySnapshot("u1", "L1", "Dynasty");
    expect(snap?.dashboard).toEqual(dash());
    expect(snap?.matchup).toEqual(matchup());
    expect(readTodaySnapshot("u1", "L1", "Non-Dynasty")).toBeNull();
    expect(readTodaySnapshot("u1", "L2", "Dynasty")).toBeNull();
  });

  it("holds sibling reads that land before the dashboard and merges them when it arrives", () => {
    writeTodaySnapshot("u1", "L1", "Dynasty", { matchup: matchup() });
    expect(readTodaySnapshot("u1", "L1", "Dynasty")).toBeNull(); // nothing is stored without a dashboard body
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() });
    expect(readTodaySnapshot("u1", "L1", "Dynasty")?.matchup).toEqual(matchup());
  });

  it("is isolated by account: stored under the user's scope, unreadable by another user, purged on sign-out", () => {
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash("mine") });
    const keys = Object.keys(window.localStorage);
    expect(keys).toHaveLength(1);
    expect(keys[0]).toBe(`u:u1:${SNAPSHOT_KEY_BASE}L1:Dynasty`);
    expect(isAccountPurgeKey(keys[0])).toBe(true);
    expect(readTodaySnapshot("u2", "L1", "Dynasty")).toBeNull();
    expect(readTodaySnapshot(null, "L1", "Dynasty")).toBeNull();
    expect(readTodaySnapshot(undefined, "L1", "Dynasty")).toBeNull();
    purgeAccountStorage();
    expect(window.localStorage.length).toBe(0);
    expect(readTodaySnapshot("u1", "L1", "Dynasty")).toBeNull();
  });

  it("refuses an entry whose embedded user does not match, even under the right key", () => {
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() });
    const key = Object.keys(window.localStorage)[0];
    const copy = JSON.parse(window.localStorage.getItem(key) as string);
    window.localStorage.setItem(`u:u2:${SNAPSHOT_KEY_BASE}L1:Dynasty`, JSON.stringify(copy));
    expect(readTodaySnapshot("u2", "L1", "Dynasty")).toBeNull();
  });

  it("writes nothing without a user or while privacy mode is on", async () => {
    writeTodaySnapshot(null, "L1", "Dynasty", { dashboard: dash() });
    writeTodaySnapshot(undefined, "L1", "Dynasty", { dashboard: dash() });
    expect(window.localStorage.length).toBe(0);
    vi.resetModules();
    vi.doMock("./privacy", () => ({ isPrivacyMode: () => true }));
    const fresh = await import("./todaySnapshot");
    fresh.writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() });
    expect(window.localStorage.length).toBe(0);
    vi.doUnmock("./privacy");
  });

  it("ignores an entry older than the maximum age (and one stamped in the future)", () => {
    const now = Date.now();
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() }, now - SNAPSHOT_MAX_AGE_MS - 1);
    expect(readTodaySnapshot("u1", "L1", "Dynasty", now)).toBeNull();
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() }, now - SNAPSHOT_MAX_AGE_MS + 1000);
    expect(readTodaySnapshot("u1", "L1", "Dynasty", now)).not.toBeNull();
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() }, now + 3_600_000);
    expect(readTodaySnapshot("u1", "L1", "Dynasty", now)).toBeNull();
  });

  it("does not store an oversized body and removes the older copy", () => {
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() });
    const big = { items: [], pad: "x".repeat(SNAPSHOT_MAX_BYTES + 10) } as unknown as DashboardResponse;
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: big });
    expect(window.localStorage.length).toBe(0);
  });

  it("keeps only the newest entries per user and leaves other users' entries alone", () => {
    const now = Date.now();
    writeTodaySnapshot("u2", "L1", "Dynasty", { dashboard: dash("other-user") }, now - 5000);
    for (let i = 0; i < SNAPSHOT_MAX_ENTRIES + 2; i += 1) {
      writeTodaySnapshot("u1", `L${i}`, "Dynasty", { dashboard: dash(`l${i}`) }, now - 1000 + i);
    }
    const mine = Object.keys(window.localStorage).filter((k) => k.startsWith("u:u1:"));
    expect(mine).toHaveLength(SNAPSHOT_MAX_ENTRIES);
    expect(readTodaySnapshot("u1", `L${SNAPSHOT_MAX_ENTRIES + 1}`, "Dynasty", now)).not.toBeNull();
    expect(readTodaySnapshot("u1", "L0", "Dynasty", now)).toBeNull();
    expect(readTodaySnapshot("u2", "L1", "Dynasty", now)).not.toBeNull();
  });

  it("survives unreadable storage and corrupt entries", () => {
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() });
    const key = Object.keys(window.localStorage)[0];
    window.localStorage.setItem(key, "{not json");
    expect(readTodaySnapshot("u1", "L1", "Dynasty")).toBeNull();
    window.localStorage.setItem(key, JSON.stringify({ v: 1, uid: "u1", leagueId: "L1", lens: "Dynasty", at: Date.now(), dashboard: { nope: true } }));
    expect(readTodaySnapshot("u1", "L1", "Dynasty")).toBeNull();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => writeTodaySnapshot("u1", "L2", "Dynasty", { dashboard: dash() })).not.toThrow();
  });

  it("clears one entry", () => {
    writeTodaySnapshot("u1", "L1", "Dynasty", { dashboard: dash() });
    clearTodaySnapshot("u1", "L1", "Dynasty");
    expect(readTodaySnapshot("u1", "L1", "Dynasty")).toBeNull();
  });
});
