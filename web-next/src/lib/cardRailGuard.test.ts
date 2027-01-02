import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// A sideways row of cards uses the shared `.card-rail` (globals.css). A bare `overflow-x-auto` clips the cards' shadows into a
// hard square, slices the next card at the edge and shows a scroll bar. Tables and the tab bar are the only other scrollers.
const TABLES_AND_TABS = ["MultiTeamTradeContent.tsx", "ProspectSheet.tsx", "WaiverBoard.tsx", "PillRow.tsx"];
const ROOT = join(__dirname, "..");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".tsx") && !e.name.includes(".test.") ? [join(dir, e.name)] : []));
}

describe("card rail", () => {
  it("is the only way to build a sideways row of cards", () => {
    const own = files(ROOT).filter((f) => /\boverflow-x-auto\b/.test(readFileSync(f, "utf8")) && !TABLES_AND_TABS.some((name) => f.endsWith(name)));
    expect(own.map((f) => f.slice(ROOT.length + 1))).toEqual([]);
  });
  it("keeps room for shadows and hides the scroll bar", () => {
    const css = readFileSync(join(ROOT, "app/globals.css"), "utf8");
    const rule = css.slice(css.indexOf(".card-rail {"), css.indexOf("}", css.indexOf(".card-rail {")));
    expect(rule).toContain("padding: 0.5rem 1.5rem 1.25rem");
    expect(rule).toContain("scrollbar-width: none");
    expect(rule).toContain("align-items: flex-start");
  });
});
