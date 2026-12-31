import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/** Below 1440px a DeskGrid is a plain column, where `self-center` shrinks a row to the middle of a phone. Desktop alignment needs the desktop prefix. */
const ROOT = join(process.cwd(), "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return path.endsWith(".tsx") && !path.endsWith(".test.tsx") ? [path] : [];
  });
}

describe("desktop layout helpers on a phone", () => {
  it("a full-width row right inside a DeskGrid is never shrunk with a bare self-* class", () => {
    const bad = files(ROOT).flatMap((path) => {
      const source = readFileSync(path, "utf8");
      return [...source.matchAll(/<DeskGrid[^>]*>\s*<\w+[^>]*className="([^"]*)"/g)].filter((m) => /(^|\s)self-(center|start|end)\b/.test(m[1] ?? "")).map(() => path);
    });
    expect(bad).toEqual([]);
  });
});
