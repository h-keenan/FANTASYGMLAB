import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A light value for a custom property set on `:root` must outrank the dark default on `:root`. `:where(...)` has no weight at all, so
 * `:where(:root[data-theme="light"]) { --x }` always loses to `:root { --x }`: that left every pop-up dark, with dark text, in light mode.
 */
const FILES = ["src/app/globals.css", "src/components/ui/ui.css"];

describe("light overrides of :root custom properties", () => {
  it.each(FILES)("%s never sets a custom property on a weightless :where(:root...)", (file) => {
    const css = readFileSync(join(process.cwd(), file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const lost = [...css.matchAll(/:where\(:root[^{}]*?\)\s*\{([^{}]*)\}/g)].flatMap((rule) => rule[1].match(/--[\w-]+(?=\s*:)/g) ?? []);
    expect(lost).toEqual([]);
  });
  it("the pop-up glass has a light value for both the system setting and the manual choice", () => {
    const css = readFileSync(join(process.cwd(), "src/components/ui/ui.css"), "utf8");
    for (const name of ["--sheet-glass-bg", "--pop-glass-bg"]) {
      expect(css).toContain(`:root:not([data-theme="dark"]) { ${name}:`);
      expect(css).toContain(`:root[data-theme="light"] { ${name}:`);
    }
  });
});

describe("frosted blur", () => {
  it.each(FILES)("%s never hand-writes the -webkit- twin", (file) => {
    // With both written, the production CSS optimizer keeps only the -webkit- one, so Chrome, Firefox and Android get no blur and the
    // page reads through every pop-up. The build adds the prefix itself. (`@supports` conditions may still name it.)
    const css = readFileSync(join(process.cwd(), file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/@supports[^{]*\{/g, "");
    expect(css).not.toContain("-webkit-backdrop-filter");
  });
});
