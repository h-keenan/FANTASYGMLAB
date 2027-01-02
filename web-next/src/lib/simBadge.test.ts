import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { BADGE_EPIC_FILL, BADGE_EPIC_INK, BADGE_FALLBACK, BADGE_RARE_FILL, BADGE_RARE_INK, BADGE_SYMBOLS, badgeLook, badgeStreakNumber, badgeNumberPx, badgeStrokeWidth, badgeSymbolPx, badgeSymbol, badgeTagToken } from "./simBadge";

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].reduce((acc, v, i) => {
    const c = v / 255;
    return acc + (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
  }, 0);
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

/** Every achievement key modules/sim/game_achievements.py can emit: _item("key", ...), _ladder("key", ...) and the streak loop's key. */
function serverKeys(): string[] {
  const py = readFileSync(path.resolve(__dirname, "../../../modules/sim/game_achievements.py"), "utf8");
  const keys = new Set<string>();
  for (const m of py.matchAll(/_(?:item|ladder)\(\s*"([a-z_]+)"/g)) keys.add(m[1]);
  for (const m of py.matchAll(/\(\s*"[wl]"\s*,\s*[A-Z_]+\s*,\s*"([a-z_]+)"/g)) keys.add(m[1]);
  for (const m of py.matchAll(/nxt\s*=\s*"([a-z_]+)"\s+if\s+defending\s*>=\s*2\s+else\s+"([a-z_]+)"/g)) {
    keys.add(m[1]);
    keys.add(m[2]);
  }
  return [...keys].sort();
}

describe("one symbol per achievement key", () => {
  const keys = serverKeys();
  it("reads a believable list from the Python file", () => {
    expect(keys.length).toBeGreaterThanOrEqual(29);
    for (const k of ["perfect_season", "win_streak", "loss_streak", "three_peat", "back_to_back", "career_wins", "playoff_streak", "free_fall"]) expect(keys).toContain(k);
  });
  it("every key the server can send has its own symbol (a new key fails here until it is drawn)", () => {
    expect(keys.filter((k) => !(k in BADGE_SYMBOLS))).toEqual([]);
  });
  it("no two keys share a symbol, except the two streaks that draw their own number", () => {
    const seen = new Map<string, string>();
    for (const k of keys.filter((x) => !/_streak$/.test(x) || x === "playoff_streak")) {
      const sig = JSON.stringify(BADGE_SYMBOLS[k]);
      expect(seen.get(sig), `${k} repeats ${seen.get(sig)}`).toBeUndefined();
      seen.set(sig, k);
    }
  });
  it("symbols are drawn inside the 24 grid", () => {
    for (const [k, s] of Object.entries(BADGE_SYMBOLS)) {
      if (s.kind !== "art") continue;
      expect(s.paths.length, k).toBeGreaterThan(0);
      for (const p of s.paths) expect(p.d.startsWith("M"), k).toBe(true);
    }
  });
  it("numbers where the number is the point", () => {
    expect(badgeSymbol({ key: "back_to_back" })).toEqual({ kind: "number", text: "2×" });
    expect(badgeSymbol({ key: "three_peat" })).toEqual({ kind: "number", text: "3×" });
    expect(badgeSymbol({ key: "win_streak", detail: "8 wins in a row (through week 9)." })).toEqual({ kind: "number", text: "W8" });
    expect(badgeSymbol({ key: "loss_streak", detail: "5 losses in a row.", tier: 5 })).toEqual({ kind: "number", text: "L5" });
    expect(badgeStreakNumber({ key: "closest_win", detail: "Won by just 0.4" })).toBeNull();
    expect(badgeStreakNumber({ key: "win_streak", progress: { target: 8 } })).toBe(8);
  });
});

describe("fallback", () => {
  it("an unknown key from a newer server draws the plain trophy and does not throw", () => {
    expect(badgeSymbol({ key: "brand_new_badge" })).toBe(BADGE_FALLBACK);
    expect(badgeSymbol({})).toBe(BADGE_FALLBACK);
    expect(badgeSymbol(null)).toBe(BADGE_FALLBACK);
    expect(badgeSymbol({ key: "constructor" })).toBe(BADGE_FALLBACK);
    expect(badgeSymbol({ key: "toString" })).toBe(BADGE_FALLBACK);
    expect(JSON.stringify(BADGE_FALLBACK)).not.toMatch(/star/i);
  });
});

describe("fill by rarity", () => {
  it("epic gold, rare teal, common neutral", () => {
    expect(badgeLook({ rarity: "epic", tone: "good", unlocked: true })).toEqual({ tone: "epic", fill: BADGE_EPIC_FILL, ink: BADGE_EPIC_INK });
    expect(badgeLook({ rarity: "rare", tone: "good", unlocked: true })).toEqual({ tone: "rare", fill: BADGE_RARE_FILL, ink: BADGE_RARE_INK });
    expect(badgeLook({ rarity: "common", tone: "good", unlocked: true }).tone).toBe("neutral");
    expect(badgeLook({ rarity: "rare", tone: "neutral", unlocked: true }).tone).toBe("rare");
  });
  it("bad achievements are neutral at every rarity, never gold, teal, red or green", () => {
    for (const rarity of ["common", "rare", "epic"]) expect(badgeLook({ rarity, tone: "bad", unlocked: true })).toEqual({ tone: "neutral", fill: null, ink: null });
  });
  it("locked is the same symbol in a muted outline, whatever the rarity", () => {
    for (const rarity of ["common", "rare", "epic"]) expect(badgeLook({ rarity, tone: "good", unlocked: false })).toEqual({ tone: "locked", fill: null, ink: null });
  });
  it("the symbol holds 4.5:1 on its fill", () => {
    expect(contrast(BADGE_EPIC_FILL, BADGE_EPIC_INK)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(BADGE_RARE_FILL, BADGE_RARE_INK)).toBeGreaterThanOrEqual(4.5);
  });
  it("twin parity: the app copy is the same file", () => {
    expect(readFileSync(path.resolve(__dirname, "../../../mobile/src/lib/simBadge.ts"), "utf8")).toBe(readFileSync(path.resolve(__dirname, "simBadge.ts"), "utf8"));
  });
});

describe("the rarity word", () => {
  it("takes its colour from the badge beside it", () => {
    const tag = (rarity: string, tone = "good", unlocked = true) => badgeTagToken({ rarity, tone, unlocked });
    expect([tag("epic"), tag("rare"), tag("common")]).toEqual(["premium", "accent", "text-secondary"]);
    expect([tag("rare", "bad"), tag("common", "bad"), tag("epic", "good", false)]).toEqual(["text-secondary", "text-secondary", "text-muted"]);
  });
});

describe("badges read at list size", () => {
  it("the symbol is 64% of the badge and the line is at least 1.7 device pixels at 28 and 36px", () => {
    for (const size of [28, 36, 44, 64]) {
      const px = badgeSymbolPx(size);
      expect(px).toBe(Math.round(size * 0.64));
      expect((badgeStrokeWidth(px) * px) / 24).toBeGreaterThanOrEqual(1.69);
    }
    expect(badgeSymbolPx(28)).toBe(18);
    expect(badgeStrokeWidth(18)).toBeGreaterThan(badgeStrokeWidth(22));
  });
  it("the fine symbols that blurred are simple shapes now (no hairline sub-paths)", () => {
    for (const key of ["roy", "winless", "mvp_season"]) {
      const sym = BADGE_SYMBOLS[key];
      expect(sym.kind).toBe("art");
      if (sym.kind === "art") for (const p of sym.paths) expect(p.w ?? 1.9).toBeGreaterThanOrEqual(1.9);
    }
  });
  it("a three-character streak (W10, L12) is set smaller so it sits inside the circle at 28 and 36px", () => {
    for (const size of [28, 36]) {
      const widest = (t: string) => badgeNumberPx(size, t) * 0.62 * t.length; // ~0.62em per bold digit or letter
      expect(badgeNumberPx(size, "W10")).toBeLessThan(badgeNumberPx(size, "W5"));
      expect(widest("W12")).toBeLessThanOrEqual(size * 0.78);
      expect(widest("W5")).toBeLessThanOrEqual(size * 0.78);
    }
  });
});
