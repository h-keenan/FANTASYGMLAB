import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Guard: the footer pills share ONE glass token and it stays opaque, so list text behind (Players, Roster ...) never reads through
// the pill labels (owner screenshot, 2026-11-17: "...RAFT PICKS . Top 2026 Round 1" showing through).
const css = readFileSync(path.resolve(__dirname, "ui.css"), "utf8");

describe("footer pill and sheet surfaces are solid", () => {
  it("--pill-glass-bg is a plain surface token and the blur is the one off-by-default frost token", () => {
    expect(/--pill-glass-bg:\s*var\(--color-surface-primary\);/.test(css)).toBe(true);
    expect(/--pill-glass-blur:\s*var\(--frost\);/.test(css)).toBe(true);
  });
  it("both footer pills use the shared token, never their own translucent fill", () => {
    for (const selector of [".bottom-tab-bar {", ".action-pill {"]) {
      const start = css.indexOf(selector);
      const block = css.slice(start, css.indexOf("}", start));
      expect(block, selector).toContain("var(--pill-glass-bg)");
      expect(block, selector).toContain("var(--pill-glass-blur)");
    }
  });
  it("the Sheet and its variants use the one solid sheet token in both light themes", () => {
    // One alias of the surface token, with no per-theme override (a :where() override lost to the plain :root rule once, which left
    // every sheet dark in light mode).
    expect(css).toContain("--sheet-backing: var(--color-surface-primary);");
    expect(css).not.toMatch(/--sheet-backing: #/);
    expect(css).toMatch(/--sheet-glass-bg:\s*var\(--sheet-backing\);/);
    const start = css.indexOf(".ui-sheet {");
    expect(css.slice(start, css.indexOf("}", start))).toContain("var(--sheet-glass-bg)");
  });
  it("the hand-built pop-up modal (.pqv-modal: team sheet, PQV) uses the same sheet token in every theme", () => {
    const globals = readFileSync(path.resolve(__dirname, "../../app/globals.css"), "utf8");
    const start = globals.indexOf(".pqv-modal {");
    expect(globals.slice(start, globals.indexOf("}", start))).toContain("var(--sheet-glass-bg)");
    for (const m of globals.matchAll(/[^{}]*\.pqv-modal\s*\{[^}]*\}/g)) {
      const bg = /background:([^;]+);/.exec(m[0])?.[1] ?? "";
      for (const a of bg.matchAll(/rgba\([^)]*,\s*([\d.]+)\)/g)) expect(Number(a[1]), m[0]).toBeGreaterThanOrEqual(0.99);
    }
  });
});
