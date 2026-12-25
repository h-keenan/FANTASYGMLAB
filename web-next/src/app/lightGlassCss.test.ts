import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "globals.css"), "utf8");

describe("light mode keeps the Liquid Glass look (same animated background and button as dark)", () => {
  it("never hides the drifting field lines, the sweep or the mid aurora in light", () => {
    expect(css).not.toMatch(/:root(?::not\(\[data-theme="dark"\]\)|\[data-theme="light"\]) \.app-background-field,\s*:root[^{]*\.app-background-sweep\s*\{\s*display:\s*none/);
    expect(css).not.toMatch(/app-background-aurora--mid\s*\{\s*display:\s*none/);
  });

  it("light aurora, glass fill and primary gradient are the approved values in both the media query and the manual override", () => {
    expect(css.match(/rgba\(0, 170, 205, 0\.3\), transparent 70%\), radial-gradient\(46% 52% at 74% 22%, rgba\(110, 100, 240, 0\.3\)/g)).toHaveLength(2);
    expect(css.match(/--glass-border: rgba\(255, 255, 255, 0\.45\);/g)).toHaveLength(2);
    expect(css.match(/rgba\(255, 255, 255, 0\.78\), rgba\(236, 246, 252, 0\.74\)/g)).toHaveLength(2);
    expect(css).not.toContain("--btn-primary-gradient: linear-gradient(180deg, #00505f, #00505f)");
  });

  it("OLED dimming stays dark-only", () => {
    expect(css).toContain(':root[data-oled="on"][data-theme="dark"] .app-background-aurora');
  });
});
