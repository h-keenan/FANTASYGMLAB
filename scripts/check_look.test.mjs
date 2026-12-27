import assert from "node:assert/strict";
import { test } from "node:test";

import fs from "node:fs";
import path from "node:path";

import { ALLOWED_FILES, KINDS, scan } from "./check_look.mjs";
import { ROOT, sourceFiles } from "./guardrails/source.mjs";

const hits = (kind, lines) => lines.filter((l) => KINDS[kind](l));

test("the one-switch files are never counted", () => {
  for (const map of Object.values(scan())) for (const file of map.keys()) assert.ok(!ALLOWED_FILES.has(file), file);
});

test("glass: a literal blur or backdrop-filter is caught, the one frost token is not", () => {
  assert.equal(hits("glass", ["backdrop-filter: blur(20px) saturate(180%);", "<BlurView intensity={40} />", "style={{ backdropFilter: 'blur(8px)' }}", 'className="backdrop-blur-md"']).length, 4);
  assert.equal(hits("glass", ["backdrop-filter: var(--frost);", "-webkit-backdrop-filter: var(--pill-glass-blur);", 'backdropFilter: "var(--frost)",']).length, 0);
});

test("glow: halos, drop shadows and coloured native shadows are caught, a plain black shadow and none are not", () => {
  const bad = ["box-shadow: 0 0 24px color-mix(in srgb, var(--color-accent) 45%, transparent);", "filter: drop-shadow(0 0 8px red);", "shadowColor: colors.accent,", "textShadow: '0 0 4px #fff'", "const glowStyle = {};"];
  assert.equal(hits("glow", bad).length, bad.length);
  assert.equal(hits("glow", ["box-shadow: none;", "shadowColor: '#000',", "boxShadow: none"]).length, 0);
});

test("gradients: CSS gradients and the app LinearGradient are caught", () => {
  assert.equal(hits("gradient", ["background: linear-gradient(180deg, #000, #111);", "import { LinearGradient } from 'expo-linear-gradient';", "background: radial-gradient(circle, red, blue)"]).length, 3);
  assert.equal(hits("gradient", ["background: var(--color-bg);"]).length, 0);
});

test("the Desk exception is exactly the two DeskSurface files, and nothing else under the Desk is allowed to blur or fade", () => {
  const desk = [...ALLOWED_FILES].filter((f) => /desk/i.test(f));
  assert.deepEqual(desk.sort(), ["mobile/src/components/desk/DeskSurface.tsx", "web-next/src/components/desk/DeskSurface.css"]);
  // Any other file (Desk or not) with a blur or gradient is counted as a finding, so the ratchet fails it.
  for (const map of [scan().glass, scan().gradient]) for (const file of map.keys()) assert.ok(!/components\/desk\//.test(file), `${file} paints blur or a fade outside DeskSurface`);
  assert.equal(hits("glass", ["backdrop-filter: blur(20px);"]).length, 1);
  assert.equal(hits("gradient", ["mask-image: linear-gradient(to left, #000, transparent);"]).length, 1);
});

test("the DeskSurface files carry no glow or coloured shadow", () => {
  for (const file of ["web-next/src/components/desk/DeskSurface.css", "mobile/src/components/desk/DeskSurface.tsx"]) {
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) continue;
    const lines = fs.readFileSync(abs, "utf8").split("\n");
    assert.equal(hits("glow", lines).length, 0, file);
  }
});

test("only Desk components import DeskSurface", () => {
  const offenders = [];
  for (const { abs, rel } of sourceFiles(/\.(tsx?|css)$/)) {
    if (/components\/desk\//.test(rel) || /\.test\./.test(rel)) continue;
    if (/DeskSurface/.test(fs.readFileSync(abs, "utf8"))) offenders.push(rel);
  }
  assert.deepEqual(offenders, []);
});
