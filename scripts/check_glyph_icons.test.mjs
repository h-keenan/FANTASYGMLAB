import assert from "node:assert/strict";
import { test } from "node:test";

import { compare, scanSource, shrink, total } from "./check_glyph_icons.mjs";

test("flags banned glyphs in JSX text and string literals, once per line per glyph", () => {
  const src = `<span>›</span>\n{open ? "▴" : "▾"}\nconst x = "Drafted ✓";\n<b>› ›</b>`;
  assert.deepEqual(scanSource(src), { "›": 2, "▴": 1, "▾": 1, "✓": 1 });
});

test("allows the middle dot, ellipsis, comments and the multiplication sign next to a digit", () => {
  const src = `<p>A · B</p>\n<p>Opening…</p>\n// ›\n * ✓ in a doc comment\n/* ✕ */\n<p>x{n} ×2 and 1.5×</p>`;
  assert.deepEqual(scanSource(src), {});
});

test("flags a close-style times sign and a lone plus used as an icon", () => {
  assert.deepEqual(scanSource(`<button>×</button>`), { "×": 1 });
  assert.deepEqual(scanSource(`<span>+</span>`), { "+": 1 });
  assert.deepEqual(scanSource(`  +\n`), { "+": 1 });
  assert.deepEqual(scanSource(`<span>+ Add</span>\nconst a = b + c;`), {});
});

test("compare reports new and cleared sites and the baseline can only shrink", () => {
  const baseline = { "a.tsx": { "›": 2 }, "b.tsx": { "✓": 1 } };
  const current = { "a.tsx": { "›": 3 }, "c.tsx": { "×": 1 } };
  const { added, cleared } = compare(current, baseline);
  assert.deepEqual(added.map((x) => `${x.file}${x.glyph}`).sort(), ["a.tsx›", "c.tsx×"]);
  assert.deepEqual(cleared.map((x) => `${x.file}${x.glyph}`), ["b.tsx✓"]);
  const next = shrink(current, baseline);
  assert.deepEqual(next, { "a.tsx": { "›": 2 } });
  assert.equal(total(next), 2);
});

test("CLI fails above the baseline by default and --warn never fails", async () => {
  const { spawnSync } = await import("node:child_process");
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const script = path.resolve("scripts/check_glyph_icons.mjs");
  // The real repo is at baseline: default mode passes.
  assert.equal(spawnSync("node", [script], { encoding: "utf8" }).status, 0);
  // An empty baseline makes every current site "new": default fails, --warn passes.
  const real = path.resolve("scripts/glyph_icons_baseline.json");
  const saved = fs.readFileSync(real, "utf8");
  try {
    fs.writeFileSync(real, "{}\n");
    // "{}" is an empty object, so --update would rewrite; only run the check modes here.
    assert.equal(spawnSync("node", [script], { encoding: "utf8" }).status, 1);
    assert.equal(spawnSync("node", [script, "--warn"], { encoding: "utf8" }).status, 0);
  } finally {
    fs.writeFileSync(real, saved);
  }
  void os;
});
