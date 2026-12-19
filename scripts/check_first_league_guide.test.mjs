import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const SCRIPT = path.join(HERE, "check_first_league_guide.mjs");
const FILES = [
  "web-next/src/lib/firstLeagueGuide.ts",
  "mobile/src/lib/firstLeagueGuide.ts",
  "web-next/src/components/FirstLeagueGuide.tsx",
  "mobile/src/screens/FirstLeagueGuideScreen.tsx",
];

function fixture(mutate = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), "guide-check-"));
  for (const rel of FILES) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    cpSync(path.join(REPO, rel), path.join(root, rel));
  }
  for (const [rel, fn] of Object.entries(mutate)) {
    const f = path.join(root, rel);
    writeFileSync(f, fn(readFileSync(f, "utf8")));
  }
  return root;
}
const run = (root) => spawnSync("node", [SCRIPT], { env: { ...process.env, GUIDE_CHECK_ROOT: root }, encoding: "utf8" });
const WEB = FILES[0];

test("the real tree passes", () => {
  assert.equal(run(REPO).status, 0);
});

test("web and mobile copies that differ fail", () => {
  const r = run(fixture({ [FILES[1]]: (s) => s + "\n// drift\n" }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /differ/);
});

test("a removed claim fails in both copies", () => {
  const edit = (s) => s.replace("Five steps.", "Five steps, about 15 minutes.");
  const r = run(fixture({ [WEB]: edit, [FILES[1]]: edit }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /15 minutes/);
});

test("an em-dash in code fails but one in a comment does not", () => {
  const dash = String.fromCharCode(0x2014);
  const bad = (s) => s.replace("Five steps.", `Five steps ${dash} go.`);
  assert.equal(run(fixture({ [WEB]: bad, [FILES[1]]: bad })).status, 1);
  const ok = (s) => s + `\n// note ${dash} fine\n`;
  assert.equal(run(fixture({ [WEB]: ok, [FILES[1]]: ok })).status, 0);
});

test("a source off the platform help domains fails", () => {
  const edit = (s) => s.replace("https://help.yahoo.com/kb/SLN25711.html", "https://example.com/x");
  const r = run(fixture({ [WEB]: edit, [FILES[1]]: edit }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /help domain/);
});

test("a renderer that stops using the shared module fails", () => {
  const r = run(fixture({ [FILES[2]]: (s) => s.replaceAll("@/lib/firstLeagueGuide", "@/lib/other") }));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /shared module/);
});
