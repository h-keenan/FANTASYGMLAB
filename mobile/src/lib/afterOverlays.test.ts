import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createOverlayStack } from "./overlayStack.ts";
import { OVERLAY_MAX_WAIT_MS, OVERLAY_SETTLE_MS, runAfterOverlaysClosed } from "./afterOverlays.ts";

function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    timers: {
      setTimeout: (fn: () => void, ms: number) => {
        const id = nextId++;
        pending.set(id, { at: now + ms, fn });
        return id;
      },
      clearTimeout: (h: unknown) => {
        pending.delete(h as number);
      },
    },
    advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    },
  };
}

// The freeze: team sheet (hidden) -> player quick view -> "Open profile". Closing only the quick view un-hid the team sheet
// while the page changed. The task must wait until BOTH are gone, plus the native dismissal.
test("navigation waits for every stacked pop-up, then for the native dismissal", () => {
  const stack = createOverlayStack();
  const t = fakeTimers();
  let teamOpen = true;
  let pqvOpen = true;
  stack.open({ id: "team", kind: "sheet", title: "Team", dismiss: () => { teamOpen = false; } });
  stack.open({ id: "pqv", kind: "sheet", title: "Player", dismiss: () => { pqvOpen = false; } });
  assert.equal(stack.isHidden("team"), true);
  let ran = 0;
  runAfterOverlaysClosed(stack, () => (ran += 1), t.timers);
  // closeAll dismissed both owners, newest first; React has not unmounted them yet.
  assert.equal(teamOpen, false);
  assert.equal(pqvOpen, false);
  t.advance(OVERLAY_SETTLE_MS * 2);
  assert.equal(ran, 0, "still mounted: no navigation yet");
  stack.close("pqv");
  assert.equal(stack.isHidden("team"), false, "the team sheet is visible again for a moment");
  t.advance(OVERLAY_SETTLE_MS - 1);
  assert.equal(ran, 0);
  stack.close("team");
  t.advance(OVERLAY_SETTLE_MS - 1);
  assert.equal(ran, 0, "the last pop-up is gone but its native dismissal is still running");
  t.advance(1);
  assert.equal(ran, 1);
  t.advance(OVERLAY_MAX_WAIT_MS * 2);
  assert.equal(ran, 1, "never twice");
});

test("a pop-up that reopens during the wait restarts the settle", () => {
  const stack = createOverlayStack();
  const t = fakeTimers();
  stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
  let ran = 0;
  runAfterOverlaysClosed(stack, () => (ran += 1), t.timers);
  stack.close("a");
  t.advance(OVERLAY_SETTLE_MS - 10);
  stack.open({ id: "b", kind: "sheet", title: "B", dismiss: () => {} });
  t.advance(30);
  assert.equal(ran, 1, "the settle already running is not cancelled; the page change is not delayed forever");
});

test("no pop-up open: it runs at once", () => {
  const stack = createOverlayStack();
  const t = fakeTimers();
  let ran = 0;
  runAfterOverlaysClosed(stack, () => (ran += 1), t.timers);
  assert.equal(ran, 1);
});

test("a pop-up that ignores its dismiss does not strand the navigation", () => {
  const stack = createOverlayStack();
  const t = fakeTimers();
  stack.open({ id: "stuck", kind: "sheet", title: "Stuck", dismiss: () => {} });
  let ran = 0;
  runAfterOverlaysClosed(stack, () => (ran += 1), t.timers);
  t.advance(OVERLAY_MAX_WAIT_MS);
  assert.equal(ran, 1);
});

test("cancel stops the navigation (the caller unmounted)", () => {
  const stack = createOverlayStack();
  const t = fakeTimers();
  stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
  let ran = 0;
  const cancel = runAfterOverlaysClosed(stack, () => (ran += 1), t.timers);
  cancel();
  stack.close("a");
  t.advance(OVERLAY_MAX_WAIT_MS * 2);
  assert.equal(ran, 0);
});

// Every route out of the quick view goes through the one path; nothing closes itself and navigates in the same tick.
test("the quick view leaves through one closeOverlaysThen path on all of its exits", () => {
  const src = readFileSync("src/components/PlayerQuickViewSheet.tsx", "utf8");
  assert.equal((src.match(/closeOverlaysThen\(/g) ?? []).length, 1);
  assert.equal((src.match(/leaveQuickView\(/g) ?? []).length, 3); // waivers, news, full profile (the actions row passes it as onNavigate)
  assert.match(src, /onNavigate=\{leaveQuickView\}/);
  assert.doesNotMatch(src, /onClose\(\);\s*\n\s*if \(navigationRef\.isReady\(\)\)/);
  // Closing the pop-ups unmounts the sheet: its queued navigation must not be cancelled by that unmount.
  assert.doesNotMatch(src, /useEffect\(\(\) => \(\) => cancelLeave/);
  const actions = readFileSync("src/components/PlayerLeagueActions.tsx", "utf8");
  assert.doesNotMatch(actions, /onNavigate\(\);/);
});
