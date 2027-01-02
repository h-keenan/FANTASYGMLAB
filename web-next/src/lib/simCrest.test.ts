import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { CREST_INK, CREST_PALETTE, crestArt, crestColor, crestInitials, crestLabel, simCrestHash, type CrestKind } from "./simCrest";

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
    expect(["Granite Lake Otters", "Work League", "copperkid", "12345"].map(crestColor)).toEqual(["#6a3fa0", "#0d6175", "#9a5b13", "#2f6b2f"]);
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
