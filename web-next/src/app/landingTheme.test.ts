import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(__dirname, "globals.css"), "utf8");

/** Body of the first rule whose selector text contains `selector`. */
function rule(selector: string): string {
  const start = css.indexOf(selector);
  expect(start, `selector ${selector}`).toBeGreaterThan(-1);
  const open = css.indexOf("{", start);
  return css.slice(open + 1, css.indexOf("}", open));
}

describe("landing theme", () => {
  it("glass surfaces read tokens, not a hard-coded color-scheme branch", () => {
    const surface = rule(".glass-surface {");
    expect(surface).toContain("var(--glass-bg)");
    expect(surface).toContain("var(--glass-border)");
    expect(rule(".glass-input {")).toContain("var(--glass-input-bg)");
  });

  it("the landing follows the phone's light or dark setting: no forced-dark token scope (combined look, 2026-12-28)", () => {
    // Replaces the old "forced-dark scope" pin: theme_contrast.mjs requires a light landing in light mode, and the founders chose to follow the phone.
    expect(css).not.toContain("body:has(.fd-landing-dark) {\n  --glass-bg");
    expect(css).not.toMatch(/body:has\(\.fd-landing-dark\) \.brand-mark-icon \{\s*filter: invert\(1\)/);
    const shell = rule(".onboarding-shell {");
    expect(shell).toContain("background: var(--color-bg)");
    expect(shell).not.toContain("background: #000");
  });

  it("the moving background reads theme tokens on every page, so its lines stay visible in light mode", () => {
    for (const selector of [".app-background-field {\n  inset", ".fd-landing-dark .onboarding-field {", "\n.onboarding-field {"]) {
      expect(rule(selector)).toContain("var(--field-line)");
      expect(rule(selector)).not.toContain("rgba(255, 255, 255");
    }
    expect(css.match(/--field-line: rgba\(16, 40, 70/g)).toHaveLength(2); // light setting and the manual Day choice
  });

  it("landing share-card variant swaps the h1 copy with a CSS flag, not a rerender", () => {
    expect(rule(".lp-share-only {")).toContain("display: none");
    expect(css).toContain("[data-share-landing] .lp-default-only");
  });

  it("landing CTAs and footer links keep 44px+ tap targets", () => {
    expect(rule(".lp .lp-cta > * {")).toContain("min-height: 52px");
    expect(rule(".lp-footer-links a {")).toContain("min-height: var(--touch-target-min)");
  });

  it("landing root is not its own scroll container (no phantom scroll space from the sweep)", () => {
    const start = css.lastIndexOf(".fd-landing-dark,\n[data-onboarding-root] {");
    const block = css.slice(start, css.indexOf("}", start));
    expect(block).toContain("overflow: clip");
    expect(block).not.toMatch(/^\s*overflow-y: auto;/m);
  });

  it("signed-in visitors never see the marketing blocks; onboarding steps scroll under a pinned footer", () => {
    expect(rule("[data-landing-signed-in] .lp-marketing {")).toContain("display: none");
    expect(rule(".onboarding-scroll {")).toContain("overflow-y: auto");
  });
});
