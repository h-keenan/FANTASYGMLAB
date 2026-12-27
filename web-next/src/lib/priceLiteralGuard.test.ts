import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * No price literal ships in user-facing code (web and app). Every price a visitor sees must come from the live plans
 * (Stripe prices on the web, the RevenueCat offering in the app). A typed "$9.99" goes stale the day the price changes,
 * which is how the site once showed $3.99 and $19.99 before the real plans loaded. Comments and tests may use examples.
 */
const ROOTS = [path.resolve(__dirname, ".."), path.resolve(__dirname, "../../../mobile/src")];
// A dollar amount with cents ("$9.99"), or a money formatter fed a bare price. Whole-dollar sample values (a $100 FAAB
// budget) are not prices and are not matched.
const PRICE = /\$\d{1,4}\.\d{2}\b|formatMoney\(\s*\d+\.\d/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "__fixtures__") continue;
      walk(full, out);
    } else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

describe("price literal guard", () => {
  it("has no hard-coded price in web or app source (comments and tests excluded)", () => {
    const hits: string[] = [];
    for (const root of ROOTS) {
      for (const file of walk(root)) {
        stripComments(readFileSync(file, "utf8"))
          .split("\n")
          .forEach((line, i) => {
            if (PRICE.test(line)) hits.push(`${path.relative(root, file)}:${i + 1}: ${line.trim().slice(0, 100)}`);
          });
      }
    }
    expect(hits).toEqual([]);
  });

  it("the billing server code has no fallback price tables", () => {
    const repo = path.resolve(__dirname, "../../..");
    for (const rel of ["modules/stripe_billing.py", "supabase/functions/billing-plans/handler.ts"]) {
      const src = stripComments(readFileSync(path.join(repo, rel), "utf8")).replace(/^\s*#.*$/gm, "");
      expect(src, rel).not.toMatch(/DEFAULT_PLAN_DETAILS\s*[:=]/);
      expect(src, rel).not.toMatch(/"\$\d+\.\d{2}"/);
    }
  });
});
