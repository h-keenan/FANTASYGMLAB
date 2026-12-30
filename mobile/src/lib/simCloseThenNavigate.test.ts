// Run with: node --experimental-strip-types --test src/lib/simCloseThenNavigate.test.ts
// Guard: in the Fantasy Sim, Wrapped and GM game files a pop-up must never close and then navigate or run a follow-up in the same
// tick (iOS keeps an invisible window that swallows every touch). Use closeOverlaysThen (lib/afterOverlays.ts) instead.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const files = [
  ...readdirSync("src/components").filter((f) => /^(Sim|SeasonWrapped|Wrapped)/.test(f) && f.endsWith(".tsx")).map((f) => `src/components/${f}`),
  "src/screens/GmGameScreen.tsx",
  "src/screens/FantasySimScreen.tsx",
];

const CLOSER = /^\s*(close\(\)|onClose\(\)|dismiss\(\)|set\w+\((false|null)\));?\s*$/;
// Follow-ups that change the page or start work: navigation, tab / hub / home / more, open, run, start, customize, leave.
const FOLLOW = /^\s*(on(Hub|AppHome|Tab|OpenTab|More|Open|Run|Start|StartGame|Customize|Leave|Exit|Back|Navigate)\w*\(|navigation\.\w+\(|setTimeout\()/;

test("the guard covers the Sim files", () => {
  assert.ok(files.length > 40);
});

test("no pop-up closes and acts in the same tick", () => {
  const bad: string[] = [];
  for (const f of files) {
    const lines = readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (CLOSER.test(line) && i + 1 < lines.length && FOLLOW.test(lines[i + 1])) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test("no same-line close-then-act", () => {
  const bad: string[] = [];
  for (const f of files) {
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (/\b(close|onClose|dismiss)\(\);\s*(on[A-Z]\w*|navigation\.\w+)\(/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test("no direct Paywall navigation under an open overlay", () => {
  const bad: string[] = [];
  for (const f of files) {
    readFileSync(f, "utf8").split("\n").forEach((line, i) => {
      if (/navigation\.navigate\(['"]Paywall['"]\)/.test(line) && !/closeOverlaysThen/.test(line)) bad.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});

test("Sim to result: Fix lineup closes the result first, then picks the fixing tab (closing resets to Home)", () => {
  const src = readFileSync("src/components/SimToControl.tsx", "utf8");
  const at = src.indexOf("simToFixTab(stop)");
  assert.ok(at > 0);
  const block = src.slice(at - 200, at + 120);
  assert.ok(block.indexOf("onClose();") < block.indexOf("onTab(tab)"));
});
