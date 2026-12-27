import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");

describe("desktop system CSS contract", () => {
  it("declares one content width and one prose width, and keeps .page-shell at the prose width", () => {
    expect(css).toContain("--content-max: 72rem");
    expect(css).toContain("--prose-max: 46rem");
    expect(css).toMatch(/\.page-shell \{[^}]*max-width: var\(--prose-max\)/);
    expect(css).toMatch(/\.page-shell-app \{ max-width: var\(--content-max\); \}/);
    expect(css).not.toContain("page-shell-wide");
  });

  it("steps gutters and gaps to 32/20 from 1024 only", () => {
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\s*:root \{ --page-gutter: 32px; --page-gap: 20px; \}/);
  });

  it("Today is one column on a phone and two columns from 1024: matchup, lead story and lineup beside the lists", () => {
    expect(css).toMatch(/\.today-cols \{ display: flex; flex-direction: column;/);
    expect(css).toMatch(/@media \(min-width: 1024px\) \{\s*\.today-cols \{ display: grid; grid-template-columns: minmax\(0, 1\.15fr\) minmax\(0, 1fr\);/);
  });

  it("has no tile grid, rail or card chrome left on Today (plain lists with hairlines only)", () => {
    for (const gone of [".bento-rows", ".today-rail", ".today-hero-desktop", ".today-phone-folded", "repeat(12, minmax(0, 1fr))"]) {
      const todayBlock = css.slice(css.indexOf(".today-cols"), css.indexOf(".matchup-grid"));
      expect(todayBlock).not.toContain(gone);
    }
    expect(css).toMatch(/\.plain-list \{[^}]*border-top: var\(--border-width-default\) solid var\(--color-border\)/);
  });

  it("grows hero numerals from 1280 and never changes phone type", () => {
    expect(css).toMatch(/@media \(min-width: 1280px\) \{\s*\.hero-numeral \{ font-size: var\(--text-hero\)/);
    expect(css).toMatch(/--text-hero: 2\.75rem;/);
  });
});
