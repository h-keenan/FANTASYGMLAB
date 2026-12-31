import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { TILE_TINT, TILE_TINT_NEUTRAL, TOPICS, TOPIC_FOR_ICON, TOPIC_FOR_PAGE, TOPIC_TOKEN, topicForIcon, topicToken, type TopicToken } from "./topicColors";
import { TAB_ICONS } from "./tabIcons";
import { ACCENT_BY_DESTINATION } from "./destinationAccents.generated";

/**
 * The topic colour map (docs/ui-patterns.md, "Topic colours"): every topic's glyph colour reaches 3:1 against the real page,
 * card, raised and muted surfaces, bare and under its own soft tile tint, in dark AND light, read from globals.css.
 * Mobile twin: mobile/src/lib/topicColors.test.ts over theme.ts.
 */
const css = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");
const rootStart = css.indexOf(":root {");
const lightMedia = css.indexOf('@media (prefers-color-scheme: light) {\n  :root:not([data-theme="dark"]) {');
const lightAttr = css.indexOf(':root[data-theme="light"] {');
const themeStatic = css.indexOf("@theme static {");
const BLOCKS: Record<"dark" | "light", string> = { dark: css.slice(rootStart, lightMedia), light: css.slice(lightAttr, themeStatic) };

function token(block: string, name: string): string {
  const m = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  if (!m) throw new Error(`--${name} missing`);
  const value = m[1].trim();
  const alias = value.match(/^var\(--([\w-]+)\)$/);
  return alias ? token(block, alias[1]) : value;
}
const rgb = (hex: string): [number, number, number] => {
  expect(hex).toMatch(/^#[0-9a-f]{6}$/i);
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const lum = ([r, g, b]: [number, number, number]) => {
  const f = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const mix = (fg: [number, number, number], bg: [number, number, number], pct: number): [number, number, number] => [0, 1, 2].map((i) => Math.round(fg[i] * pct + bg[i] * (1 - pct))) as [number, number, number];

const SURFACES = ["color-bg", "color-surface-primary", "color-surface-secondary", "color-surface-raised", "color-surface-muted"];

describe("topic colour map", () => {
  it("covers every required topic", () => {
    for (const t of ["today", "team", "matchup", "waivers", "rankings", "players", "trades", "plan", "draft", "games", "commissioner", "leagues", "sim", "news", "social", "account", "pro", "display", "notifications", "privacy", "help", "legal", "export", "session"]) expect(TOPICS).toContain(t);
  });
  it("gives every destination the colour its side menu row has (the generated destination accents), so they cannot drift", () => {
    for (const [id, token] of Object.entries(ACCENT_BY_DESTINATION)) {
      const topic = TOPIC_FOR_PAGE[id];
      expect(topic, `${id} has a topic`).toBeDefined();
      expect(topicToken(topic), id).toBe(token);
    }
  });
  it("spreads the settings topics over the non-red, non-gold colours", () => {
    const settings = ["display", "notifications", "privacy", "help", "legal", "export", "session"] as const;
    for (const t of settings) expect(["danger", "premium", "warning"], t).not.toContain(topicToken(t));
    expect(new Set(settings.map(topicToken)).size).toBeGreaterThanOrEqual(4);
  });
  it("only points page and icon lookups at real topics and real glyphs", () => {
    for (const t of [...Object.values(TOPIC_FOR_PAGE), ...Object.values(TOPIC_FOR_ICON)]) expect(TOPICS).toContain(t);
    for (const name of Object.keys(TOPIC_FOR_ICON)) expect(Object.keys(TAB_ICONS), name).toContain(name);
    expect(topicForIcon("players")).toBe("players");
    expect(topicForIcon("nope")).toBeUndefined();
  });
  for (const mode of ["dark", "light"] as const) {
    it(`${mode}: every topic glyph reaches 3:1 on every surface, bare and under its own tile tint`, () => {
      const block = BLOCKS[mode];
      for (const topic of TOPICS) {
        const glyph = rgb(token(block, `color-${TOPIC_TOKEN[topic] as TopicToken}`));
        for (const s of SURFACES) {
          const surface = rgb(token(block, s));
          expect(ratio(glyph, surface), `${mode} ${topic} on ${s}`).toBeGreaterThanOrEqual(3);
          expect(ratio(glyph, mix(glyph, surface, TILE_TINT / 100)), `${mode} ${topic} on tinted ${s}`).toBeGreaterThanOrEqual(3);
        }
      }
    });
  }
  for (const mode of ["dark", "light"] as const) {
    it(`${mode}: the state tones an icon tile can carry also reach 3:1 under the tile tint`, () => {
      const block = BLOCKS[mode];
      for (const name of ["color-success", "color-danger", "color-warning", "color-accent", "color-action"]) {
        const glyph = rgb(token(block, name));
        for (const s of SURFACES) {
          const surface = rgb(token(block, s));
          expect(ratio(glyph, mix(glyph, surface, TILE_TINT / 100)), `${mode} ${name} on tinted ${s}`).toBeGreaterThanOrEqual(3);
        }
      }
    });

    it(`${mode}: the grey tone reaches 3:1 under its softer tint`, () => {
      const block = BLOCKS[mode];
      const glyph = rgb(token(block, "color-text-muted"));
      for (const s of SURFACES) expect(ratio(glyph, mix(glyph, rgb(token(block, s)), TILE_TINT_NEUTRAL / 100)), `${mode} muted on tinted ${s}`).toBeGreaterThanOrEqual(3);
    });
  }
});
