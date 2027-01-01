import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  LEAGUE_PAGE_ROOTS,
  clearProtectedReturnPath,
  consumeProtectedReturnPath,
  discardProtectedReturnPath,
  leagueIdOfReturnPath,
  returnPathIsNotTheirs,
  readProtectedReturnPath,
  safeProtectedPath,
  storeProtectedReturnPath,
} from "./protectedRouteReturn";

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe("safeProtectedPath", () => {
  it("accepts same-origin relative paths", () => {
    expect(safeProtectedPath("/premium")).toBe("/premium");
    expect(safeProtectedPath("/connect-league?x=1#y")).toBe("/connect-league?x=1#y");
  });

  it.each(["https://evil.com", "//evil.com", "/\\evil.com", "javascript:alert(1)", "premium", "", "/a\nb"])(
    "rejects %j",
    (v) => expect(safeProtectedPath(v)).toBeNull(),
  );

  it("rejects non-strings", () => {
    expect(safeProtectedPath(null)).toBeNull();
    expect(safeProtectedPath(undefined)).toBeNull();
  });
});

describe("store/read/clearProtectedReturnPath", () => {
  it("round-trips a stored path", () => {
    const storage = memStorage();
    storeProtectedReturnPath(storage, "/premium");
    expect(readProtectedReturnPath(storage)).toBe("/premium");
  });

  it("never stores an unsafe path", () => {
    const storage = memStorage();
    storeProtectedReturnPath(storage, "https://evil.com");
    expect(readProtectedReturnPath(storage)).toBeNull();
  });

  it("expires after the TTL", () => {
    const storage = memStorage();
    const at = 1_000_000;
    storeProtectedReturnPath(storage, "/connect-league", at);
    expect(readProtectedReturnPath(storage, at + 59 * 60 * 1000)).toBe("/connect-league");
    expect(readProtectedReturnPath(storage, at + 61 * 60 * 1000)).toBeNull();
  });

  it("rejects a clock-skewed future timestamp", () => {
    const storage = memStorage();
    storeProtectedReturnPath(storage, "/premium", 1_000_000);
    expect(readProtectedReturnPath(storage, 999_000)).toBeNull();
  });

  it("clear removes it", () => {
    const storage = memStorage();
    storeProtectedReturnPath(storage, "/premium");
    clearProtectedReturnPath(storage);
    expect(readProtectedReturnPath(storage)).toBeNull();
  });

  it("is a no-op without storage", () => {
    expect(() => storeProtectedReturnPath(null, "/premium")).not.toThrow();
    expect(readProtectedReturnPath(null)).toBeNull();
    expect(() => clearProtectedReturnPath(undefined)).not.toThrow();
  });

  it("tolerates malformed JSON already in storage", () => {
    const storage = memStorage();
    storage.setItem("fd_protected_route_return_path", "{not json");
    expect(readProtectedReturnPath(storage)).toBeNull();
  });
});


describe("a remembered link that is not the person's", () => {
  it("names the league of a league page, and nothing for other pages", () => {
    expect(leagueIdOfReturnPath("/matchup/123?week=4")).toBe("123");
    expect(leagueIdOfReturnPath("/players/espn%3A9%3A2026/p1")).toBe("espn:9:2026");
    expect(leagueIdOfReturnPath("/premium")).toBeNull();
    expect(leagueIdOfReturnPath("/join/ABCD")).toBeNull();
    expect(leagueIdOfReturnPath("//evil.test/matchup/1")).toBeNull();
  });

  it("is not theirs only when it is a league page of a league they are not in", () => {
    expect(returnPathIsNotTheirs("/matchup/999", ["123"])).toBe(true);
    expect(returnPathIsNotTheirs("/matchup/123", ["123", "456"])).toBe(false);
    expect(returnPathIsNotTheirs("/premium", ["123"])).toBe(false);
    expect(returnPathIsNotTheirs("/join/ABCD", [])).toBe(false);
  });

  it("lists every page folder that takes a league id (so a new one cannot be forgotten)", () => {
    const app = path.join(process.cwd(), "src/app");
    const folders = readdirSync(app, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(app, entry.name, "[leagueId]")))
      .map((entry) => entry.name)
      .filter((name) => name !== "season-forecast")
      .sort();
    expect([...LEAGUE_PAGE_ROOTS].sort()).toEqual(folders);
  });

  it("is dropped once the person connects their own league", () => {
    window.localStorage.clear();
    storeProtectedReturnPath(window.localStorage, "/matchup/999");
    discardProtectedReturnPath();
    expect(consumeProtectedReturnPath()).toBeNull();
  });
});
