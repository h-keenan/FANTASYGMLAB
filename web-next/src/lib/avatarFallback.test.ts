import { describe, expect, it } from "vitest";

import { isRealHeadshotId, avatarChain, avatarMonogram, pickAvatarSource } from "./avatarFallback";

describe("avatar fallback chain", () => {
  it("real player: headshot, then monogram", () => {
    const input = { playerId: "4046", name: "Patrick Mahomes", position: "QB" };
    expect(avatarChain(input).map((s) => s.kind)).toEqual(["headshot", "monogram"]);
    expect(pickAvatarSource(input, []).kind).toBe("headshot");
    expect(pickAvatarSource(input, ["headshot:4046"])).toMatchObject({ kind: "monogram", label: "PM", position: "QB" });
  });

  it("team defense: our own helmet, never a headshot or an NFL logo, then monogram", () => {
    const input = { playerId: "SF", name: "49ers D/ST", position: "DEF", team: "SF" };
    const first = pickAvatarSource(input, []);
    expect(first).toMatchObject({ kind: "helmet", team: "SF" });
    expect(pickAvatarSource(input, [first.key]).kind).toBe("monogram");
  });

  it("monogramOnly (share cards): no headshot or team logo, ever", () => {
    expect(avatarChain({ playerId: "4046", name: "Patrick Mahomes", position: "QB", monogramOnly: true }).map((s) => s.kind)).toEqual(["monogram"]);
    expect(avatarChain({ playerId: "SF", name: "49ers D/ST", position: "DEF", team: "SF", monogramOnly: true }).map((s) => s.kind)).toEqual(["monogram"]);
  });

  it("made-up sim player (no id): monogram straight away", () => {
    expect(pickAvatarSource({ playerId: null, name: "Ranked Player 0", position: "WR" }, [])).toMatchObject({ kind: "monogram", label: "R0", position: "WR" });
  });

  it("monogram is never empty", () => {
    expect(avatarMonogram({})).toBe("?");
    expect(avatarMonogram({ team: "buf" })).toBe("BUF");
    expect(avatarMonogram({ name: "Odell Beckham Jr." })).toBe("OB");
    expect(avatarMonogram({ name: "Ignored", label: "XY" })).toBe("XY");
    // A whole name passed as the label becomes initials, so it never overflows the ring.
    expect(avatarMonogram({ label: "Test Q" })).toBe("TQ");
    expect(avatarMonogram({ label: "Aaron" })).toBe("AA");
    expect(avatarMonogram({ label: "DEN" })).toBe("DEN");
    expect(pickAvatarSource({}, ["anything"]).kind).toBe("monogram");
  });

  it("a defense with an unknown team goes straight to the monogram", () => {
    expect(avatarChain({ playerId: "12", position: "DEF", team: "12" }).map((s) => s.kind)).toEqual(["monogram"]);
  });
});

describe("sample / made-up ids", () => {
  it("never get a headshot URL (it can only 404): monogram only", () => {
    expect(isRealHeadshotId("s1")).toBe(false);
    expect(isRealHeadshotId("4046")).toBe(true);
    expect(avatarChain({ playerId: "w1", name: "Pat Handcuffer" }).map((s) => s.kind)).toEqual(["monogram"]);
  });
});
