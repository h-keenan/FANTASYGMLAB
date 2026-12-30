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

  it("reflows the Today bento 2 columns at 768 and the 12-column cockpit at 1280, the hero beside the rail, loaded and skeleton alike", () => {
    expect(media(768)).toContain("repeat(2, minmax(0, 1fr))");
    expect(media(1280)).toContain("repeat(12, minmax(0, 1fr))");
    const base = media(768);
    expect(base).toContain('[data-testid="today-matchup"]');
    expect(base).toContain('[data-testid="team-status-hero-loading"]');
    expect(base).toContain("grid-column: 1 / -1");
    const desk = media(1280);
    // The hero (and its skeleton) spans 8 of 12 beside the 4-wide rail.
    expect(desk).toMatch(/\[data-testid="today-matchup"\],\s*\.today-shell > \[data-testid="team-status-hero-loading"\] \{ grid-column: span 8; \}/);
    expect(desk).toMatch(/\.today-rail \{ grid-column: span 4; align-self: start; \}/);
    // The skeleton tiles follow the same placement rules as the loaded ones.
    expect(desk).toContain('[data-testid="skeleton-tile-news"]');
    expect(desk).toContain('[data-testid="skeleton-tile-nextWeek"]');
    // Nothing from the old 3 / 4 column bento is left to fight the 12-column grid.
    expect(media(1280)).not.toContain("repeat(3, minmax(0, 1fr))");
    expect(media(1600)).not.toContain("repeat(4, minmax(0, 1fr))");
  });

  it("packs the 12-column bento into two full 6+6 rows (lineup + news, playoffs + next week); waiver and trade tiles step aside for the rail", () => {
    const span = (css: string, key: string) => css.match(new RegExp(`\\[data-testid="overview-${key}"\\][^{]*\\{[^}]*grid-column: span (\\d+)`))?.[1];
    const desk = media(1280);
    expect(["lineup", "playoffs", "news", "nextWeek"].map((k) => span(desk, k))).toEqual(["6", "6", "6", "6"]);
    const order = (k: string) => Number(desk.match(new RegExp(`\\[data-testid="overview-${k}"\\][^{]*\\{[^}]*order: (\\d+)`))?.[1]);
    // Row 1 = lineup + news, row 2 = playoffs + next week: orders ascend in that sequence.
    expect([order("lineup"), order("news"), order("playoffs"), order("nextWeek")]).toEqual([2, 4, 6, 8]);
    expect(span(desk, "waivers")).toBeUndefined();
    const from1024 = media(1024);
    for (const key of ["overview-waivers", "skeleton-tile-waivers", "overview-trades", "skeleton-tile-trades"]) expect(from1024).toContain(`[data-testid="${key}"]`);
    expect(from1024).toMatch(/display: none !important/);
  });

  it("shows the rail and the hero's desktop extras only from 1024 (a full row under the hero until 1280)", () => {
    expect(css).toMatch(/\.today-rail, \.today-hero-desktop \{ display: none; \}/);
    expect(media(1024)).toMatch(/\.today-rail \{ display: flex; grid-column: 1 \/ -1;|\.today-hero-desktop \{ display: flex; \}/);
  });

  it("grows hero numerals from 1280 and never changes phone type", () => {
    expect(css).toMatch(/@media \(min-width: 1280px\) \{\s*\.hero-numeral \{ font-size: var\(--text-hero\)/);
    expect(css).toMatch(/--text-hero: 2\.75rem;/);
  });
});
