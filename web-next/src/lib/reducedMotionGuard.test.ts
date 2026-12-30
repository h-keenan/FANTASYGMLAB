import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard: every animation that loops forever is switched off under prefers-reduced-motion. A new `infinite` animation in any
 * stylesheet needs its selector inside a reduced-motion block that sets `animation: none` (a `--modifier` class is covered by
 * its base class). Loops in markup (Tailwind animate-pulse) must be `motion-safe:` or paired with `motion-reduce:animate-none`.
 * Spinners that show a running request (animate-spin) are progress, not decoration, and are exempt.
 */
const SRC = join(__dirname, "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every top-level-or-nested `selector { body }` pair, with the enclosing at-rule prelude. */
function rules(css: string): { prelude: string; selector: string; body: string }[] {
  const found: { prelude: string; selector: string; body: string }[] = [];
  const walkBlock = (text: string, prelude: string) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === "{") depth += 1;
        else if (text[j] === "}") depth -= 1;
        j += 1;
      }
      const inner = text.slice(open + 1, j - 1);
      if (head.startsWith("@")) {
        if (!head.startsWith("@keyframes")) walkBlock(inner, head);
      } else found.push({ prelude, selector: head, body: inner });
      i = j;
    }
  };
  walkBlock(stripComments(css), "");
  return found;
}

const splitSelectors = (selector: string) => selector.split(",").map((s) => s.trim().replace(/\s+/g, " ")).filter(Boolean);
const base = (selector: string) => selector.replace(/--[a-z0-9-]+/g, "");

describe("reduced motion guard", () => {
  const sheets = walk(SRC).filter((f) => f.endsWith(".css"));

  it("has a reduced-motion rule for every infinite animation", () => {
    const missing: string[] = [];
    for (const file of sheets) {
      const all = rules(readFileSync(file, "utf8"));
      const off = new Set<string>();
      for (const r of all) {
        if (/prefers-reduced-motion:\s*reduce/.test(r.prelude) && /animation(-name)?\s*:\s*none/.test(r.body)) {
          for (const s of splitSelectors(r.selector)) off.add(s);
        }
      }
      for (const r of all) {
        if (!/infinite/.test(r.body) || !/animation/.test(r.body)) continue;
        if (/prefers-reduced-motion:\s*reduce/.test(r.prelude)) continue;
        for (const s of splitSelectors(r.selector)) {
          if (!off.has(s) && !off.has(base(s))) missing.push(`${file.slice(SRC.length + 1)}: ${s}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it("keeps decorative Tailwind loops behind motion-safe", () => {
    const offenders: string[] = [];
    for (const file of walk(SRC).filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f))) {
      const source = readFileSync(file, "utf8");
      for (const m of source.matchAll(/[^\s"'`]*animate-(pulse|ping|bounce)/g)) {
        if (!/motion-safe:/.test(m[0])) offenders.push(`${file.slice(SRC.length + 1)}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
