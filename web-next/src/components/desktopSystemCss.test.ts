import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
const media = (min: number) => {
  // The body of each `@media (min-width: Npx) { ... }` block that starts at the top level and mentions .today-shell.
  const out: string[] = [];
  const re = new RegExp(`@media \\(min-width: ${min}px\\) \\{`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    let depth = 1;
    let i = re.lastIndex;
    while (depth > 0 && i < css.length) depth += css[i] === "{" ? 1 : css[i] === "}" ? -1 : 0, i++;
    out.push(css.slice(re.lastIndex, i - 1));
  }
  return out.filter((b) => b.includes(".today-shell")).join("\n");
};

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

  it("reflows the Today bento 2 / 3 / 4 columns at 768 / 1280 / 1600, the hero its own full row, loaded and skeleton alike", () => {
    expect(media(768)).toContain("repeat(2, minmax(0, 1fr))");
    expect(media(1280)).toContain("repeat(3, minmax(0, 1fr))");
    expect(media(1600)).toContain("repeat(4, minmax(0, 1fr))");
    const base = media(768);
    expect(base).toContain('[data-testid="today-matchup"]');
    expect(base).toContain('[data-testid="team-status-hero-loading"]');
    expect(base).toContain("grid-column: 1 / -1");
    // The skeleton tiles follow the same placement rules as the loaded ones.
    expect(media(1600)).toContain('[data-testid="skeleton-tile-news"]');
    expect(media(1280)).toContain('[data-testid="skeleton-tile-nextWeek"]');
  });

  it("packs every bento row full: 3 columns are three wide tiles each beside one half tile, 4 columns 1+1+2 then 2+1+1", () => {
    const span = (css: string, key: string) => css.match(new RegExp(`\\[data-testid="overview-${key}"\\][^{]*\\{[^}]*grid-column: span (\\d)`))?.[1];
    const three = media(1280);
    expect(["waivers", "trades", "news"].map((k) => span(three, k))).toEqual(["2", "2", "2"]);
    expect(["lineup", "playoffs", "nextWeek"].map((k) => span(three, k))).toEqual(["1", "1", "1"]);
    const four = media(1600);
    expect(["trades", "news", "waivers"].map((k) => span(four, k))).toEqual(["2", "1", "2"]);
  });

  it("grows hero numerals from 1280 and never changes phone type", () => {
    expect(css).toMatch(/@media \(min-width: 1280px\) \{\s*\.hero-numeral \{ font-size: var\(--text-hero\)/);
    expect(css).toMatch(/--text-hero: 2\.75rem;/);
  });
});
