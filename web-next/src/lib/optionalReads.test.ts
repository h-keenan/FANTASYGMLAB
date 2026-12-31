import { describe, expect, it } from "vitest";

import { optionalFailedText, picksUnread, readOptional, readOptionalIfServed } from "./optionalReads";

describe("readOptional", () => {
  it("returns the value, or the fallback and a failed flag", async () => {
    expect(await readOptional(() => Promise.resolve(5), 0)).toEqual({ value: 5, failed: false });
    expect(await readOptional(() => Promise.reject(new Error("x")), 0)).toEqual({ value: 0, failed: true });
  });
  it("names what did not load in plain words", () => {
    expect(optionalFailedText([])).toBe("");
    expect(optionalFailedText(["draft picks"])).toBe("Draft picks did not load.");
    expect(optionalFailedText(["draft picks", "rosters", "IDP values"])).toBe("Draft picks, rosters and IDP values did not load.");
  });
});

describe("picksUnread", () => {
  it("counts a failed read and a server that is not ready, never a valid no-picks answer", () => {
    expect(picksUnread(true, "")).toBe(true);
    expect(picksUnread(false, "no_player_data")).toBe(true);
    expect(picksUnread(false, "no_rankings_data")).toBe(true);
    expect(picksUnread(false, "")).toBe(false);
    expect(picksUnread(false, undefined)).toBe(false);
    expect(picksUnread(false, "espn_not_supported")).toBe(false);
    expect(picksUnread(false, "manual_not_supported")).toBe(false);
  });
});

describe("readOptionalIfServed", () => {
  it("never asks an imported league's platform for a route it cannot answer, and does not call that a failed read", async () => {
    let asked = 0;
    const read = () => { asked += 1; return Promise.resolve(5); };
    expect(await readOptionalIfServed("espn:1:2026", "/idp/values", read, 0)).toEqual({ value: 0, failed: false });
    expect(asked).toBe(0);
    expect(await readOptionalIfServed("espn:1:2026", "/rosters", read, 0)).toEqual({ value: 5, failed: false });
    expect(await readOptionalIfServed("123", "/idp/values", read, 0)).toEqual({ value: 5, failed: false });
    expect(await readOptionalIfServed("123", "/idp/values", () => Promise.reject(new Error("x")), 0)).toEqual({ value: 0, failed: true });
  });
});
