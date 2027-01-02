import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/** Loading places draw the shape of what is coming (components/Skeleton.tsx), on web and in the app; never a bare "Loading" line. */
const ROOTS = [path.join(__dirname, ".."), path.join(__dirname, "../../../mobile/src")];
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return full.endsWith(".tsx") && !full.includes(".test.") ? [full] : [];
  });
}
const sources = ROOTS.flatMap(files).map((file) => ({ file, text: readFileSync(file, "utf8") }));

describe("loading words", () => {
  it("finds both platforms", () => {
    expect(sources.length).toBeGreaterThan(400);
  });
  it("no screen shows the bare word Loading in place of a skeleton", () => {
    expect(sources.filter((s) => />\s*Loading\s*</.test(s.text)).map((s) => s.file)).toEqual([]);
  });
  it("a skeleton label names the thing only: the region adds the word Loading itself", () => {
    expect(sources.filter((s) => /<Skeleton\w*[^>]*label="Loading\b/.test(s.text)).map((s) => s.file)).toEqual([]);
  });
});
