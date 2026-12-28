import assert from "node:assert/strict";
import { test } from "node:test";

import { ALLOWED_FILES, KINDS, LOOK, activeKinds, scan } from "./check_look.mjs";

const hits = (kind, lines) => lines.filter((l) => KINDS[kind](l));

test("the one-switch files are never counted", () => {
  for (const map of Object.values(scan())) for (const file of map.keys()) assert.ok(!ALLOWED_FILES.has(file), file);
});

test("glass: a literal blur or backdrop-filter is caught, the one frost token is not", () => {
  assert.equal(hits("glass", ["backdrop-filter: blur(20px) saturate(180%);", "<BlurView intensity={40} />", "style={{ backdropFilter: 'blur(8px)' }}", 'className="backdrop-blur-md"']).length, 4);
  assert.equal(hits("glass", ["backdrop-filter: var(--frost);", "-webkit-backdrop-filter: var(--pill-glass-blur);", 'backdropFilter: "var(--frost)",']).length, 0);
});

test("glow: halos, drop shadows and coloured native shadows are caught, a plain black shadow and none are not", () => {
  const bad = ["box-shadow: 0 0 24px color-mix(in srgb, var(--color-accent) 45%, transparent);", "filter: drop-shadow(0 0 8px red);", "shadowColor: colors.accent,", "const glowStyle = {};"];
  assert.equal(hits("glow", bad).length, bad.length);
  assert.equal(hits("glow", ["box-shadow: none;", "shadowColor: '#000',", "boxShadow: none"]).length, 0);
});

test("gradients: CSS gradients and the app LinearGradient are caught", () => {
  assert.equal(hits("gradient", ["background: linear-gradient(180deg, #000, #111);", "import { LinearGradient } from 'expo-linear-gradient';", "background: radial-gradient(circle, red, blue)"]).length, 3);
  assert.equal(hits("gradient", ["background: var(--color-bg);"]).length, 0);
});

test("text glow is caught in every look, and none is not", () => {
  assert.equal(hits("textGlow", ["text-shadow: 0 0 8px red;", "textShadow: '0 0 4px #fff'"]).length, 2);
  assert.equal(hits("textGlow", ["text-shadow: none;"]).length, 0);
});

test("the checked kinds follow lib/look.ts", () => {
  const kinds = activeKinds();
  assert.ok(kinds.includes("textGlow"));
  assert.equal(kinds.includes("glass"), LOOK.surface === "solid");
  assert.equal(kinds.includes("gradient"), LOOK.background === "plain");
});
