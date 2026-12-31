import { beforeEach, describe, expect, it, vi } from "vitest";

import { pathForSwitch, rememberPage, resetPlaceMemory } from "./placeMemoryStore";

describe("placeMemoryStore", () => {
  beforeEach(() => resetPlaceMemory());
  const a = { kind: "league", leagueId: "L1", leagueName: "Corner Booth" } as const;
  const sim = { kind: "simHome", page: "home" } as const;

  it("switching back lands on the page last seen there, else the place's home", () => {
    expect(pathForSwitch(a)).toBe("/dashboard/L1?name=Corner%20Booth");
    rememberPage(a, "/waivers/L1?name=Corner%20Booth");
    rememberPage({ kind: "simHome", page: "friends" }, "/friends");
    expect(pathForSwitch(a)).toBe("/waivers/L1?name=Corner%20Booth");
    expect(pathForSwitch(sim)).toBe("/friends");
  });

  it("survives a reload of the page (same tab) and ignores a stored page that no longer applies", async () => {
    rememberPage(a, "/waivers/L1?name=Corner%20Booth");
    expect(JSON.parse(window.sessionStorage.getItem("fgl:place-memory") ?? "{}")).toEqual({ "league:L1": "/waivers/L1?name=Corner%20Booth" });
    // A reload is a fresh module reading the same tab storage.
    vi.resetModules();
    let fresh = await import("./placeMemoryStore");
    expect(fresh.pathForSwitch(a)).toBe("/waivers/L1?name=Corner%20Booth");
    window.sessionStorage.setItem("fgl:place-memory", JSON.stringify({ "league:L1": "/gm-game" }));
    vi.resetModules();
    fresh = await import("./placeMemoryStore");
    expect(fresh.pathForSwitch(a)).toBe("/dashboard/L1?name=Corner%20Booth");
  });
});
