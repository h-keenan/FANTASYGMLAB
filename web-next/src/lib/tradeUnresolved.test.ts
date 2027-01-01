import { describe, expect, it } from "vitest";

import { unresolvedHeld, unresolvedName, type HeldAsset } from "./tradeUnresolved";

const held: HeldAsset[] = [
  { id: "1", name: "Ann Runner", side: "send", kind: "player" },
  { id: "2026:1:3", name: "2026 1st", side: "receive", kind: "pick" },
  { id: "9", name: " ", side: "receive", kind: "player" },
];

describe("unresolvedHeld", () => {
  it("names only the assets the server could not find, on their own side", () => {
    expect(unresolvedHeld(["2026:1:3", "9"], held).map((a) => [a.id, a.side])).toEqual([
      ["2026:1:3", "receive"],
      ["9", "receive"],
    ]);
  });
  it("lists nothing for no ids, and skips ids the page no longer holds", () => {
    expect(unresolvedHeld(undefined, held)).toEqual([]);
    expect(unresolvedHeld(["404"], held)).toEqual([]);
  });
  it("never shows a blank name", () => {
    expect(unresolvedName(held[2])).toBe("A player");
    expect(unresolvedName({ ...held[2], kind: "pick" })).toBe("A draft pick");
  });
});
