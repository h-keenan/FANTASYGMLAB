import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/** Every .tsx under components and app, as [path, text]. */
function sources(dir: string): [string, string][] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sources(path);
    return e.name.endsWith(".tsx") && !e.name.includes(".test.") ? [[path, readFileSync(path, "utf8")] as [string, string]] : [];
  });
}

describe("a tint on a glass card", () => {
  it("sits over the glass, never in place of it (without the glass the light-mode labels fall under AA)", () => {
    const tags = [...sources("src/components"), ...sources("src/app")].flatMap(([path, text]) => (text.match(/<[A-Za-z][^<]*?glass-surface[^<]*?backgroundImage:[^}]*\}/g) ?? []).map((tag) => ({ path, tag })));
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.filter((t) => !t.tag.includes("var(--glass-under-tint)")).map((t) => t.path)).toEqual([]);
  });
});
