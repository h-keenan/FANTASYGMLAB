import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The text-contrast gate for the combined palette (founder decisions 2026-12-27 and 2026-12-28): every text color clears 4.5:1 on every surface it is
 * allowed on, in dark AND light, computed from the real tokens in globals.css (aliases resolved). Twin of
 * mobile/src/lib/contrast.test.ts over theme.ts; mobile webTokenSync.test.ts pins the two palettes to each other.
 */
const css = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");

const rootStart = css.indexOf(":root {");
const lightMedia = css.indexOf('@media (prefers-color-scheme: light) {\n  :root:not([data-theme="dark"]) {');
const lightAttr = css.indexOf(':root[data-theme="light"] {');
const themeStatic = css.indexOf("@theme static {");
const BLOCKS: Record<"dark" | "light", string> = {
  dark: css.slice(rootStart, lightMedia),
  light: css.slice(lightAttr, themeStatic),
};

function token(block: string, name: string): string {
  const m = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`--${name} missing`);
  const value = m[1].trim();
  const alias = value.match(/^var\(--([\w-]+)\)$/);
  return alias ? token(block, alias[1]) : value;
}
function rgb(hex: string): [number, number, number] {
  expect(hex, `${hex} must be a 6-digit hex`).toMatch(/^#[0-9a-f]{6}$/i);
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(rgb(a)), luminance(rgb(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = ["color-text-primary", "color-text-secondary", "color-text-muted"];
const SURFACES = ["color-bg", "color-surface-primary", "color-surface-raised"];
const SEMANTIC = ["color-accent", "color-success", "color-money", "color-danger", "color-warning", "color-injury", "color-injury-q"];

/** Every surface text can sit on (the page, the app shell, cards, the nested tile, the muted well). */
const ALL_SURFACES = ["color-bg", "color-shell", "color-surface-primary", "color-surface-secondary", "color-surface-raised", "color-surface-muted"];
/** The families painted as text: position, grade, tier, prestige, delta, category, plus the named meaning colors. */
const TEXT_FAMILY = /^color-(position|grade|tier|prestige|delta|cat)-[a-z-]+$/;
const NAMED_MEANING = ["color-injury", "color-injury-q", "color-diagnostic", "color-opportunity", "color-danger", "color-warning", "color-success", "color-money", "color-accent"];
/** Dark prestige depth/development are the two lowest rungs of a ladder that has to stay dimmer than the rungs above; they are never painted as text on the web. */
const NOT_TEXT = new Set(["dark:color-prestige-depth", "dark:color-prestige-development"]);

/**
 * Injury red stays a true red in dark (founder decision 2026-12-18: injuries are red; a shade light enough for 4.5:1 on the nested tile
 * reads pink). It clears 4.5:1 on the page and the cards, and 3:1 on the nested tile, where it is only a short bold status label.
 */
const floorFor = (mode: string, name: string, surface: string): number => (mode === "dark" && name === "color-injury" && surface === "color-surface-raised" ? 3 : 4.5);

function tokenNames(block: string): string[] {
  return [...block.matchAll(/--([\w-]+):\s*#[0-9a-f]{6}\b/gi)].map((m) => m[1]).filter((n) => TEXT_FAMILY.test(n) && !n.endsWith("-soft") && !n.endsWith("-glow") && !n.includes("strong"));
}

for (const mode of ["dark", "light"] as const) {
  const block = BLOCKS[mode];
  describe(`${mode} palette contrast`, () => {
    it("every position, grade, tier, prestige, delta and category color clears 4.5:1 on every surface it can sit on", () => {
      const names = [...new Set([...tokenNames(block), ...NAMED_MEANING])].filter((n) => !NOT_TEXT.has(`${mode}:${n}`));
      expect(names.length).toBeGreaterThan(30);
      for (const t of names) for (const s of ALL_SURFACES) expect(contrast(token(block, t), token(block, s)), `${mode} ${t} on ${s}`).toBeGreaterThanOrEqual(floorFor(mode, t, s));
    });

    it("body text clears 4.5:1 on the page, the card and the nested tile", () => {
      for (const t of TEXT) for (const s of SURFACES) expect(contrast(token(block, t), token(block, s)), `${t} on ${s}`).toBeGreaterThanOrEqual(4.5);
    });
    it("accent, green, red and yellow text clear 4.5:1 on the page and the card", () => {
      for (const t of SEMANTIC) for (const s of ["color-bg", "color-surface-primary"]) expect(contrast(token(block, t), token(block, s)), `${t} on ${s}`).toBeGreaterThanOrEqual(4.5);
    });
    it("ink on a filled accent button clears 4.5:1", () => {
      expect(contrast(token(block, "color-on-accent"), token(block, "color-accent-strong"))).toBeGreaterThanOrEqual(4.5);
    });
    it("the primary button label clears 4.5:1 on its fill (dark ink on bright cyan, white on dark teal)", () => {
      const from = mode === "dark" ? css.indexOf("--btn-primary-ink:") : css.indexOf("--btn-primary-ink:", css.indexOf(':root[data-theme="light"] {\n  --glass-bg'));
      const ink = /--btn-primary-ink:\s*(#[0-9a-f]{6})/i.exec(css.slice(from))![1];
      expect(contrast(ink, token(block, "color-accent-strong"))).toBeGreaterThanOrEqual(4.5);
    });
    it("white label on the red Delete button clears 4.5:1 (the light red is for text only)", () => {
      expect(contrast(token(block, "color-on-danger"), token(block, "color-danger-strong"))).toBeGreaterThanOrEqual(4.5);
    });
    it("the page colour under the animated background: black in dark, pale glacier blue in light", () => {
      expect(token(block, "color-bg")).toBe(mode === "dark" ? "#000000" : "#d9e3ea");
    });
  });
}

describe("the system font", () => {
  it("is the platform font, not a webfont", () => {
    expect(token(BLOCKS.dark, "font-family-sans")).toMatch(/^system-ui, -apple-system/);
  });
});
