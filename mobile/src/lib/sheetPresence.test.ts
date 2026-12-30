import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { sheetPresenceInitial, sheetPresenceReduce, sheetPresented, sheetRenders } from "./sheetPresence.ts";

test("a closing sheet slides out, then stays rendered (hidden) until its Modal reports the dismissal", () => {
  let s = sheetPresenceInitial(true);
  assert.deepEqual(s, { mounted: true, leaving: false, retained: true });
  s = sheetPresenceReduce(s, { type: "leave" });
  assert.equal(sheetPresented(false, s), true, "still presented during the slide");
  s = sheetPresenceReduce(s, { type: "hide", signal: true });
  assert.equal(sheetPresented(false, s), false, "Modal hidden");
  assert.equal(sheetRenders(false, s), true, "but still mounted so React Native can report onDismiss");
  s = sheetPresenceReduce(s, { type: "dismissed" });
  assert.equal(sheetRenders(false, s), false);
});

test("a nested sheet has no Modal of its own: nothing is retained", () => {
  const s = sheetPresenceReduce(sheetPresenceInitial(true), { type: "hide", signal: false });
  assert.equal(sheetRenders(false, s), false);
});

test("an onDismiss from a Modal only hidden behind a newer pop-up does not end an open sheet", () => {
  const s = sheetPresenceReduce(sheetPresenceInitial(true), { type: "dismissed" });
  assert.deepEqual(s, sheetPresenceInitial(true));
});

test("reopening while the Modal is still dismissing presents it again", () => {
  let s = sheetPresenceReduce(sheetPresenceInitial(true), { type: "hide", signal: true });
  s = sheetPresenceReduce(s, { type: "open" });
  assert.deepEqual(s, { mounted: true, leaving: false, retained: true });
});

test("the shared Sheet keeps its Modal mounted for the native signal, with a guard so it can never hang", () => {
  const src = readFileSync("src/components/Sheet.tsx", "utf8");
  assert.match(src, /onDismiss=\{finished\}/);
  assert.match(src, /visible=\{presented && !hidden\}/);
  assert.match(src, /Platform\.OS === 'ios' \? DISMISS_MAX_MS : DISMISS_FALLBACK_MS/);
  assert.match(src, /nativeDismissals\.begin\(dismissId, true\)/);
  assert.doesNotMatch(src, /setMounted\(false\)/, "the Modal is no longer unmounted straight after the slide");
});

test("owners that stop rendering a pop-up hold it until its Modal reports", () => {
  const owners: Record<string, number> = {
    "src/components/TeamNameLink.tsx": 1,
    "src/screens/TeamsScreen.tsx": 1,
    "src/components/LeagueRecapPanel.tsx": 1,
    "src/screens/PlayerDetailScreen.tsx": 1,
    "src/components/SeasonWrapped.tsx": 2,
    "src/components/SimWatch.tsx": 1,
    "src/screens/BasketballScreen.tsx": 1,
    "src/components/SimGameLeague.tsx": 1,
    "src/components/SimRecapStory.tsx": 2,
    "src/components/SimHomeParts.tsx": 1,
    "src/components/SimLeagueFeed.tsx": 1,
    "src/components/SimGameOffseason.tsx": 2,
    "src/components/SimRealism.tsx": 2,
    "src/components/SimGameDynastyParts.tsx": 1,
  };
  for (const [file, n] of Object.entries(owners)) assert.equal((readFileSync(file, "utf8").match(/<HoldWhileClosing>/g) ?? []).length, n, file);
});

test("a pop-up that leads to another page closes through closeOverlaysThen, never close-and-navigate in one tick", () => {
  const mp = readFileSync("src/components/ManagerProfileModal.tsx", "utf8");
  assert.equal((mp.match(/closeOverlaysThen\(/g) ?? []).length, 2);
  assert.doesNotMatch(mp, /onClose\(\);\s*\n\s*navigation\.navigate/);
  assert.match(readFileSync("src/components/SeasonWrapped.tsx", "utf8"), /closeOverlaysThen\(\(\) => navigation\.navigate\('Paywall'\)\)/);
});
