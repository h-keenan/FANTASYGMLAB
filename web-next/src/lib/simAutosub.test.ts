import { describe, expect, it } from "vitest";

import {
  autosubParts,
  autosubSwitchNote,
  backupChoices,
  backupSummary,
  recapAutosubCount,
  recapRowAutosub,
  recapSubLines,
  recapSubNote,
  slotAutosubLine,
  slotAutosubSpoken,
  subShortName,
  type SimSlotAutosub,
} from "./simAutosub";

const ON = { on: true, by_commissioner: false };
const OFF = { on: false, by_commissioner: false };
const KELLER = { id: "k", name: "Austin Keller Jr.", pos: "WR" };
const STONE = { id: "s", name: "Elijah Stone", pos: "WR" };
const out = (over: Partial<SimSlotAutosub> = {}): SimSlotAutosub => ({ player: { status: "out" }, ...over });

describe("subShortName", () => {
  it("keeps the whole surname and any suffix", () => {
    expect(subShortName("Austin Keller Jr.")).toBe("A. Keller Jr.");
    expect(subShortName("Malik Ross")).toBe("M. Ross");
    expect(subShortName("Ravens")).toBe("Ravens");
  });
});

describe("slotAutosubLine (a row grows a line only when it matters)", () => {
  it("a starter who is out with a sub lined up shows the sub, in green terms", () => {
    const line = slotAutosubLine(out({ sub: { player: KELLER, reason: "out", note: "Out (ankle)" } }), ON);
    expect(line).toMatchObject({ kind: "sub", text: "Sub: A. Keller Jr." });
    expect(slotAutosubSpoken("Malik Ross", line!)).toBe("Malik Ross is not expected to play. Sub: A. Keller Jr.");
  });
  it("a healthy starter with his own chosen backup shows the backup", () => {
    expect(slotAutosubLine({ player: { status: "healthy" }, backup: STONE }, ON)).toMatchObject({ kind: "backup", text: "Backup: E. Stone" });
  });
  it("the sub wins over the backup when both exist (he is who plays)", () => {
    expect(slotAutosubLine(out({ backup: STONE, sub: { player: STONE, reason: "out", note: "Out (ankle)" } }), ON)?.kind).toBe("sub");
  });
  it("an out or bye starter nobody can replace says so, and a healthy row says nothing", () => {
    expect(slotAutosubLine(out(), ON)).toEqual({ kind: "no_sub", text: "No sub available", player: null });
    expect(slotAutosubLine({ player: { status: "bye" } }, ON)?.kind).toBe("no_sub");
    expect(slotAutosubLine({ player: { status: "healthy" } }, ON)).toBeNull();
    expect(slotAutosubLine({ player: { status: "questionable" } }, ON)).toBeNull();
  });
  it("draws nothing when the field is missing (older game, ranked, real league)", () => {
    expect(slotAutosubLine(out(), undefined)).toBeNull();
    expect(slotAutosubLine(out(), null)).toBeNull();
    expect(slotAutosubLine({}, ON)).toBeNull();
  });
  it("with autosub off there is no sub or no-sub line, but a chosen backup is still named", () => {
    expect(slotAutosubLine(out({ sub: { player: KELLER, reason: "out", note: "Out" } }), OFF)).toBeNull();
    expect(slotAutosubLine(out(), OFF)).toBeNull();
    expect(slotAutosubLine({ backup: STONE }, OFF)?.kind).toBe("backup");
  });
});

describe("backupSummary", () => {
  it("says the chosen name, Auto with the sub's name, or just Auto", () => {
    expect(backupSummary({ backup: STONE })).toEqual({ text: "Elijah Stone", chosen: true });
    expect(backupSummary(out({ sub: { player: KELLER, reason: "out", note: "" } }))).toEqual({ text: "Auto: Austin Keller Jr.", chosen: false });
    expect(backupSummary({})).toEqual({ text: "Auto", chosen: false });
  });
});

describe("backupChoices", () => {
  it("uses the app's own slot rule, so flex stays in one place", () => {
    const bench = [{ id: "a", pos: "WR" }, { id: "b", pos: "RB" }, { id: "c", pos: "TE" }];
    const accepts = (slot: string, pos: string) => (slot === "FLEX" ? pos !== "QB" : slot === pos);
    expect(backupChoices("WR", bench, accepts).map((p) => p.id)).toEqual(["a"]);
    expect(backupChoices("FLEX", bench, accepts).map((p) => p.id)).toEqual(["a", "b", "c"]);
    expect(backupChoices("QB", bench, accepts)).toEqual([]);
  });
});

describe("autosubParts (the Lineup header)", () => {
  it("says 'sub in' for one, a count for more, and No sub available in yellow", () => {
    const sub = { sub: { player: KELLER, reason: "out", note: "" } };
    expect(autosubParts([out(sub), { player: { status: "healthy" } }], ON)).toEqual([{ key: "sub", text: "sub in", tone: "success" }]);
    expect(autosubParts([out(sub), out(sub)], ON)[0].text).toBe("2 subs in");
    expect(autosubParts([out()], ON)).toEqual([{ key: "nosub", text: "No sub available", tone: "warning" }]);
    expect(autosubParts([out(sub), out()], ON).map((p) => p.key)).toEqual(["sub", "nosub"]);
  });
  it("adds nothing when autosub is missing, off, or nobody is out", () => {
    expect(autosubParts([out()], undefined)).toEqual([]);
    expect(autosubParts([out()], OFF)).toEqual([]);
    expect(autosubParts([{ player: { status: "healthy" } }], ON)).toEqual([]);
  });
});

describe("switch note", () => {
  it("words on and off", () => {
    expect(autosubSwitchNote(true)).toMatch(/^On\./);
    expect(autosubSwitchNote(false)).toMatch(/^Off\./);
  });
});

describe("recap rows", () => {
  const sub = { sub_for: { name: "Malik Ross" }, sub_reason: "out", sub_note: "Out (ankle)", player: { name: "Austin Keller Jr." } };
  it("a sub row has a Sub tag and 'In for M. Ross, out (ankle)'", () => {
    expect(recapSubNote(sub)).toBe("In for M. Ross, out (ankle)");
    expect(recapRowAutosub(sub)).toEqual({ tag: "Sub", note: "In for M. Ross, out (ankle)", tone: "success" });
    expect(recapSubNote({ ...sub, sub_note: "On a bye", sub_reason: "bye" })).toBe("In for M. Ross, on a bye");
  });
  it("an empty spot has nobody to name", () => {
    expect(recapSubNote({ sub_reason: "empty", sub_note: "Empty spot", player: { name: "Austin Keller Jr." } })).toBe("In an empty spot");
  });
  it("a no_sub row says so and has no tag", () => {
    expect(recapRowAutosub({ no_sub: true })).toEqual({ tag: null, note: "No sub available", tone: "muted" });
  });
  it("an ordinary row and an old recap carry nothing", () => {
    expect(recapRowAutosub({})).toBeNull();
    expect(recapSubNote({})).toBe("");
  });
  it("counts and one story line per sub", () => {
    expect(recapAutosubCount([sub, {}])).toBe("1 autosub");
    expect(recapAutosubCount([sub, sub])).toBe("2 autosubs");
    expect(recapAutosubCount([{}, { no_sub: true }])).toBe("");
    expect(recapSubLines([sub, {}, sub])).toEqual(["Autosub put A. Keller Jr. in for M. Ross.", "Autosub put A. Keller Jr. in for M. Ross."]);
    expect(recapSubLines([{ sub_reason: "empty", player: { name: "Austin Keller Jr." } }])).toEqual(["Autosub put A. Keller Jr. in an empty spot."]);
    expect(recapSubLines([])).toEqual([]);
  });
  it("no text contains a dash used as punctuation", () => {
    const all = [recapSubNote(sub), ...recapSubLines([sub]), autosubSwitchNote(true), autosubSwitchNote(false)].join(" ");
    expect(all).not.toMatch(/[–—]/);
  });
});
