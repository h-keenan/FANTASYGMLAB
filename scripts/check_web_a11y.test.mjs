import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { radioWithoutHook, scanPressed, scanTitles } from "./check_web_a11y.mjs";

function app(files) {
  const dir = mkdtempSync(path.join(tmpdir(), "a11y-app-"));
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(dir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  return dir;
}
const META = `export const metadata = { title: "x" };`;

test("titles: a route needs its own, and the root layout does not count", () => {
  const dir = app({ "layout.tsx": META, "page.tsx": "", "waivers/page.tsx": "", "news/page.tsx": "", "news/layout.tsx": META });
  assert.deepEqual(scanTitles(dir), ["/waivers"]);
});

test("titles: a dynamic folder shares the title above it, a named sub-page does not", () => {
  const dir = app({
    "matchup/layout.tsx": META,
    "matchup/[leagueId]/page.tsx": "",
    "sim-leagues/layout.tsx": META,
    "sim-leagues/[id]/chat/page.tsx": "",
    "sim-leagues/[id]/draft/page.tsx": "",
    "sim-leagues/[id]/draft/layout.tsx": META,
    "learn/[key]/page.tsx": `export async function generateMetadata() { return {}; }`,
  });
  assert.deepEqual(scanTitles(dir), ["/sim-leagues/[id]/chat"]);
});

test("radios: role=radio needs the shared hook", () => {
  assert.equal(radioWithoutHook(`<button role="radio" aria-checked={on} />`), true);
  assert.equal(radioWithoutHook(`<button role={multi ? undefined : "radio"} />`), true);
  assert.equal(radioWithoutHook(`const radios = useRadioGroup(0);\n<button {...radios.item(0)} role="radio" />`), false);
  assert.equal(radioWithoutHook(`<div role="radiogroup">`), false);
});

test("pressed: a changing aria-label or changing visible words next to aria-pressed is flagged", () => {
  assert.equal(scanPressed(`<button aria-pressed={on} aria-label={on ? "Remove X" : "Queue X"}>q</button>`).length, 1);
  assert.equal(scanPressed("<button aria-pressed={queued} aria-label={`${queued ? 'Remove' : 'Queue'} ${name}`}>q</button>").length, 1);
  assert.equal(scanPressed(`<Button aria-pressed={on}>{on ? "Dropping" : "Drop"}</Button>`).length, 1);
});

test("pressed: a fixed name with aria-pressed is fine", () => {
  assert.equal(scanPressed(`<button aria-pressed={on} aria-label={\`Queue \${name}\`}>q</button>`).length, 0);
  assert.equal(scanPressed(`<button aria-pressed={on}>Follow</button>`).length, 0);
  assert.equal(scanPressed(`<button aria-pressed={on} aria-label="Give X">{on ? "Giving" : "Give"}</button>`).length, 0);
  assert.equal(scanPressed(`<button aria-pressed={on} style={{ color: on ? "red" : "blue" }}><span style={{ a: on ? "x" : "y" }} />Follow</button>`).length, 0);
});
