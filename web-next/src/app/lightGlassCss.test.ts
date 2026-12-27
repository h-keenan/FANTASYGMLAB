import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "globals.css"), "utf8");

describe("the Apple dark look: plain page, solid surfaces, light follows the device", () => {
  it("has no ambient background, field lines or sweep in the global stylesheet", () => {
    expect(css).not.toContain("app-background");
    expect(css).not.toContain("repeating-linear-gradient");
    expect(css).not.toContain("field-drift-x");
  });

  it("surfaces are solid: the glass tokens alias the grey ramp and the one frost token is off", () => {
    expect(css).toContain("--frost: none;");
    expect(css).toContain("--glass-bg: var(--color-surface-primary);");
    expect(css).toContain("--glass-nested-bg: var(--color-surface-raised);");
    // The one allowed backdrop-filter value is var(--frost); a literal blur() would be a second, per-rule frost.
    expect(css).not.toMatch(/backdrop-filter:\s*blur\(/);
  });

  it("dark is pure black and light is the grouped light grey, in the media query and the manual override", () => {
    expect(css.match(/--color-bg: #000000;/g)?.length).toBe(1);
    expect(css.match(/--color-bg: #f2f2f7;/g)).toHaveLength(2);
    expect(css.match(/--color-surface-primary: #1c1c1e;/g)).toHaveLength(1);
    expect(css.match(/--color-surface-primary: #ffffff;/g)).toHaveLength(2);
  });

  it("one blue accent replaces the cyan in both themes", () => {
    expect(css).toContain("--color-accent: #4da3ff;");
    expect(css).toContain("--color-accent: #0066cc;");
    expect(css).not.toContain("#67e8f9");
    expect(css).not.toContain("#22d3ee");
  });

  it("OLED black adds nothing: the base is already pure black", () => {
    expect(css).not.toContain("data-oled");
  });
});
