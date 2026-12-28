import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Guard: the footer pills share ONE glass token and it stays strongly tinted (88%+; was 95%+ before the 2026-12-28 frosted-glass decision), so list text behind (Players, Roster ...) never reads through
// the pill labels (owner screenshot, 2026-11-17: "...RAFT PICKS . Top 2026 Round 1" showing through).
const css = readFileSync(path.resolve(__dirname, "ui.css"), "utf8");

describe("footer pill glass", () => {
  it("defines --pill-glass-bg with at least 88% opaque stops (a strong tint behind small text) and a strong blur", () => {
    const token = /--pill-glass-bg:([^;]+);/.exec(css)?.[1] ?? "";
    const alphas = [...token.matchAll(/(\d+)%, transparent/g)].map((m) => Number(m[1]));
    expect(alphas.length).toBeGreaterThanOrEqual(2);
    for (const a of alphas) expect(a).toBeGreaterThanOrEqual(88);
    const blur = /--pill-glass-blur:\s*blur\((\d+)px\)/.exec(css)?.[1];
    expect(Number(blur)).toBeGreaterThanOrEqual(24);
  });
  it("both footer pills use the shared token, never their own translucent fill", () => {
    for (const selector of [".bottom-tab-bar {", ".action-pill {"]) {
      const start = css.indexOf(selector);
      const block = css.slice(start, css.indexOf("}", start));
      expect(block, selector).toContain("var(--pill-glass-bg)");
      expect(block, selector).toContain("var(--pill-glass-blur)");
    }
  });
  it("the Sheet, its glass variant and both light themes use the one strongly tinted (93%) sheet token", () => {
    const tokens = [...css.matchAll(/--sheet-glass-bg:([^;]+);/g)].map((m) => m[1]);
    expect(tokens.length).toBe(3); // dark + the two light selectors
    for (const t of tokens) for (const m of t.matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(0.9);
    const start = css.indexOf(".ui-sheet {");
    expect(css.slice(start, css.indexOf("}", start))).toContain("var(--sheet-glass-bg)");
    const globals = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
    const g = globals.indexOf(".ui-sheet.gm-orb-sheet {");
    expect(globals.slice(g, globals.indexOf("}", g))).toContain("var(--sheet-glass-bg)");
  });
  it("the hand-built pop-up modal (.pqv-modal: team sheet, PQV) uses the same opaque sheet token in every theme", () => {
    const globals = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
    const start = globals.indexOf(".pqv-modal {");
    expect(globals.slice(start, globals.indexOf("}", start))).toContain("var(--sheet-glass-bg)");
    // No theme override may put a see-through fill back on it.
    for (const m of globals.matchAll(/[^{}]*\.pqv-modal\s*\{[^}]*\}/g)) {
      const bg = /background:([^;]+);/.exec(m[0])?.[1] ?? "";
      for (const a of bg.matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)) expect(Number(a[1]), m[0]).toBeGreaterThanOrEqual(0.9);
    }
  });
});
