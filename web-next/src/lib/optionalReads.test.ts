import { describe, expect, it } from "vitest";

import { optionalFailedText, picksUnread, readOptional } from "./optionalReads";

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
