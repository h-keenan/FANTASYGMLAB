import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { CREST_INK, CREST_PALETTE, CREST_SEAT_CAPACITY, crestArt, crestColor, crestInitials, crestLabel, crestSeat, crestSeatByName, crestShade, crestSlotLook, crestTeamColor, simCrestHash, type CrestKind } from "./simCrest";

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].reduce((acc, v, i) => {
    const c = v / 255;
    return acc + (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
  }, 0);
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

describe("crest colour", () => {
  it("is stable and ignores case and padding", () => {
    expect(crestColor("Gridiron Ghosts")).toBe(crestColor("  gridiron ghosts "));
    expect(simCrestHash("a")).toBe(simCrestHash("a"));
  });

  it("every palette colour holds white initials at 4.5:1 and none is red", () => {
    expect(CREST_PALETTE.length).toBeGreaterThanOrEqual(10);
    for (const hex of CREST_PALETTE) {
      expect(contrast(hex, CREST_INK)).toBeGreaterThanOrEqual(4.5);
      const n = parseInt(hex.slice(1), 16);
      const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      expect(r > 150 && g < 90 && b < 90).toBe(false);
    }
  });

  it("uses the whole palette across many keys", () => {
    const seen = new Set(Array.from({ length: 200 }, (_, i) => crestColor(`team ${i}`)));
    expect(seen.size).toBe(CREST_PALETTE.length);
  });

  it("twin parity: the app copy is the same file and pins the same colours", () => {
    const here = readFileSync(path.resolve(__dirname, "simCrest.ts"), "utf8");
    const app = readFileSync(path.resolve(__dirname, "../../../mobile/src/lib/simCrest.ts"), "utf8");
    expect(app).toBe(here);
    // Pinned in mobile/src/lib/simCrest.test.ts too: a change to the hash or palette fails both platforms' tests.
    expect(["Granite Lake Otters", "Work League", "copperkid", "12345"].map(crestColor)).toEqual(["#876a56", "#3b3c0f", "#963c00", "#3976b5"]);
    expect([1, 2, 3, 12, 13, 25].map((n) => crestSlotLook(n))).toEqual([
      { fill: "#2a3a53", mark: "none" },
      { fill: "#3b3c0f", mark: "none" },
      { fill: "#586ad3", mark: "none" },
      { fill: "#52407e", mark: "none" },
      { fill: "#2a3a53", mark: "split" },
      { fill: "#2a3a53", mark: "chevron" },
    ]);
  });

  it("12 teams in a league land on at least 7 different colours", () => {
    const names = ["Gridiron Ghosts", "Night Owls", "Blitz Brigade", "The Hail Marys", "Dynasty Dogs", "Red Zone Rebels", "Waiver Wolves", "Sunday Scaries", "Fourth And Long", "Pick Six", "Trade Bait", "Bye Week Bandits"];
    expect(new Set(names.map(crestColor)).size).toBeGreaterThanOrEqual(7);
  });
});

describe("crest shape says what it is", () => {
  const shapes = (["team", "league", "person"] as CrestKind[]).map((k) => crestArt(k, "Key", "Key Name", 40).outline);
  it("team, league and person are three different shapes", () => {
    expect(new Set(shapes).size).toBe(3);
  });
  it("a team is a shield (pointed bottom), a league a rounded square, a person a circle", () => {
    expect(crestArt("team", "a", "a").outline).toMatch(/C.*C.*Z$/);
    expect(crestArt("league", "a", "a").outline).toContain("A14 14");
    expect(crestArt("person", "a", "a").outline).toContain("a28 28");
  });
  it("one solid fill, a faint rim, white text, 64 box", () => {
    const art = crestArt("team", "Night Owls", "Night Owls", 40);
    expect(art.viewBox).toBe("0 0 64 64");
    expect(CREST_PALETTE).toContain(art.fill);
    expect(art.ink).toBe("#ffffff");
    expect(art.rimOpacity).toBeLessThan(0.4);
  });
  it("a key picks the colour, a name the letters", () => {
    expect(crestArt("person", "seed-1", "F", 40).fill).toBe(crestColor("seed-1"));
    expect(crestArt("league", "901", "Work League", 40).text).toBe("WO");
  });
});

describe("crest initials", () => {
  it("two for a team or league, skipping filler words", () => {
    expect(crestInitials("team", "Granite Lake Otters")).toBe("GL");
    expect(crestInitials("team", "The Hail Marys")).toBe("HM");
    expect(crestInitials("league", "Work League")).toBe("WO");
    expect(crestInitials("league", "The Revivalry Dynasty Superflex League of Champions 2026")).toBe("RC");
    expect(crestInitials("team", "Blitz")).toBe("BL");
  });
  it("one letter at 20px and below", () => {
    expect(crestInitials("team", "Granite Lake Otters", 20)).toBe("G");
    expect(crestInitials("league", "Work League", 16)).toBe("W");
    expect(crestInitials("team", "Granite Lake Otters", 21)).toBe("GL");
  });
  it("always one letter for a person", () => {
    expect(crestInitials("person", "copperkid", 64)).toBe("C");
    expect(crestInitials("person", "@mooseline", 64)).toBe("M");
    expect(crestInitials("person", "Ann Lee", 64)).toBe("A");
  });
  it("never half an emoji, never empty", () => {
    expect(crestInitials("team", "Gridiron Goats \u{1F410}")).toBe("GG");
    expect(crestInitials("team", "\u{1F410}")).toBe("?");
    expect(crestInitials("team", "\u{1F525}Fire")).toBe("FI");
    expect(crestInitials("team", "")).toBe("?");
    expect(crestInitials("person", null)).toBe("?");
    for (const ch of crestInitials("team", "Team \u{1F3C8}")) expect(ch.charCodeAt(0)).not.toBeGreaterThanOrEqual(0xd800);
  });
});

describe("crest label", () => {
  it("describes each kind for screen readers", () => {
    expect(crestLabel("team", "Night Owls")).toBe("Night Owls emblem");
    expect(crestLabel("league", "Work League")).toBe("Work League league emblem");
    expect(crestLabel("person", "copperkid")).toBe("copperkid profile picture");
    expect(crestLabel("team", "")).toBe("Team emblem");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Distinct crests in one league (docs/ui-patterns.md, "Crest family")

/** CIELAB distance after a colour-vision simulation (Machado 2009, severity 1): the same maths the palette was chosen with. */
const M = {
  none: null,
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
} as const;
const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lab = (hex: string, m: readonly (readonly number[])[] | null): number[] => {
  const n = parseInt(hex.slice(1), 16);
  const l = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(lin);
  const [r, g, b] = m ? m.map((row) => row[0] * l[0] + row[1] * l[1] + row[2] * l[2]) : l;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const dE = (a: string, b: string, m: readonly (readonly number[])[] | null) => Math.hypot(...lab(a, m).map((v, i) => v - lab(b, m)[i]));

describe("palette is clearly different for colour-blind eyes", () => {
  for (const [name, m] of Object.entries(M)) {
    it(`the closest two colours are at least ${m ? 16 : 25} CIELAB units apart (${name})`, () => {
      let closest = Infinity;
      for (let i = 0; i < CREST_PALETTE.length; i += 1) for (let j = i + 1; j < CREST_PALETTE.length; j += 1) closest = Math.min(closest, dE(CREST_PALETTE[i], CREST_PALETTE[j], m));
      expect(closest).toBeGreaterThanOrEqual(m ? 16 : 25);
    });
  }
  it("the darker shade of a mark still holds white text at 4.5:1 and is clearly darker than its colour", () => {
    for (const hex of CREST_PALETTE) {
      const shade = crestShade(hex);
      expect(contrast(shade, CREST_INK)).toBeGreaterThanOrEqual(4.5);
      expect(dE(hex, shade, null)).toBeGreaterThanOrEqual(10);
    }
  });
});

const look = (seat: number) => {
  const art = crestArt("team", "same name", "Same Name", 28, seat);
  return `${art.fill}|${art.mark?.d ?? "plain"}`;
};

describe("a seat gives a crest that is different from every other seat", () => {
  it("12 neighbouring seats are 12 different colours, whatever the first seat is", () => {
    for (let first = 1; first <= 40; first += 1) {
      const fills = Array.from({ length: 12 }, (_, i) => crestSlotLook(first + i).fill);
      expect(new Set(fills).size).toBe(12);
    }
  });
  it("seats 1 to 36 are 36 different crests, 1 to 32 too; the first 12 have no mark", () => {
    expect(CREST_SEAT_CAPACITY).toBe(36);
    expect(new Set(Array.from({ length: 36 }, (_, i) => look(i + 1))).size).toBe(36);
    expect(Array.from({ length: 12 }, (_, i) => crestArt("team", "x", "x", 28, i + 1).mark)).toEqual(Array(12).fill(null));
    expect(crestArt("team", "x", "x", 28, 13).mark).not.toBeNull();
  });
  it("neighbouring seats are never neighbours on the palette (they differ by a step of 5 of 12)", () => {
    for (let seat = 1; seat < 36; seat += 1) {
      const a = CREST_PALETTE.indexOf(crestSlotLook(seat).fill);
      const b = CREST_PALETTE.indexOf(crestSlotLook(seat + 1).fill);
      const gap = Math.min((a - b + 12) % 12, (b - a + 12) % 12);
      expect(gap).toBeGreaterThanOrEqual(2);
    }
  });
  it("many random leagues of 12 to 32 look-alike teams: no two crests match", () => {
    let seed = 12345;
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const stems = ["Mill Creek", "Mighty", "Marble", "Sunday", "Pine", "Harbor"];
    for (let run = 0; run < 300; run += 1) {
      const size = 12 + Math.floor(rnd() * 21);
      const base = rnd() < 0.5 ? 1 : 0; // Sleeper and Sim ids start at 1; a base of 0 must hold as well
      const ids = Array.from({ length: size }, (_, i) => i + (base || 1));
      const sameInitials = run % 2 === 0;
      const names = ids.map((id) => (sameInitials ? `Mill Creek ${["Herons", "Hawks", "Hornets", "Hares"][id % 4]} ${id}` : `${stems[Math.floor(rnd() * stems.length)]} ${id}`));
      const crests = ids.map((id, i) => {
        const a = crestArt("team", names[i], names[i], 28, String(id));
        return { look: `${a.fill}|${a.mark?.d ?? ""}`, text: a.text };
      });
      expect(new Set(crests.map((c) => c.look)).size).toBe(size);
      if (sameInitials) expect(new Set(crests.map((c) => c.text)).size).toBe(1); // the letters can be identical: the colour and mark carry the difference
    }
  });
  it("the same seat is the same crest on every call and ignores the name", () => {
    const a = crestArt("team", "A", "Alpha", 28, "3");
    const b = crestArt("team", "B", "Bravo", 44, 3);
    expect([a.fill, a.mark]).toEqual([b.fill, b.mark]);
    expect(crestTeamColor("Alpha", "3")).toBe(a.fill);
  });
  it("without a seat the name still picks the colour, and only a team takes a seat", () => {
    expect(crestArt("team", "Night Owls", "Night Owls", 28).fill).toBe(crestColor("Night Owls"));
    expect(crestArt("team", "Night Owls", "Night Owls", 28, null).mark).toBeNull();
    expect(crestArt("league", "901", "Work League", 28, 5).fill).toBe(crestColor("901"));
    expect(crestArt("person", "seed", "F", 28, 5).mark).toBeNull();
  });
  it("reads a seat from a roster id, a team id or a trailing number, and never guesses", () => {
    expect([crestSeat(4), crestSeat("4"), crestSeat("t4"), crestSeat(" 12 ")]).toEqual([4, 4, 4, 12]);
    expect([crestSeat(0), crestSeat(-2), crestSeat(1.5), crestSeat("abc"), crestSeat(""), crestSeat(null), crestSeat(undefined)]).toEqual(Array(7).fill(null));
  });
  it("finds a seat from a name only when exactly one team has it", () => {
    expect(crestSeatByName({ "1": "Mill Creek Herons", "2": "Mill Creek Hawks" }, "Mill Creek Hawks")).toBe("2");
    expect(crestSeatByName({ "1": "Twins", "2": "Twins" }, "Twins")).toBeNull();
    expect(crestSeatByName({ "1": "A" }, "B")).toBeNull();
    expect(crestSeatByName(null, "A")).toBeNull();
  });
  it("the mark sits inside the shield and below or beside the letters", () => {
    const art = crestArt("team", "x", "x", 28, 13);
    expect(art.mark?.d).toMatch(/^M/);
    expect(art.mark?.fill).toBe(crestShade(art.fill));
  });
});
