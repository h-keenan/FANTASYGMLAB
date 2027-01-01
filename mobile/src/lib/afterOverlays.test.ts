import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createOverlayStack } from "./overlayStack.ts";
import { OVERLAY_MAX_WAIT_MS, runAfterOverlaysClosed } from "./afterOverlays.ts";
import { DISMISS_FALLBACK_MS, DISMISS_MAX_MS, createNativeDismissals } from "./nativeDismissals.ts";

function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const micro: (() => void)[] = [];
  const flush = () => {
    while (micro.length) micro.shift()!();
  };
  return {
    flush,
    timers: {
      defer: (fn: () => void) => micro.push(fn),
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
      flush();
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

function setup() {
  const t = fakeTimers();
  const stack = createOverlayStack();
  const dismissals = createNativeDismissals(t.timers);
  return { t, stack, dismissals };
}

// The freeze: team sheet (hidden) -> player quick view -> "Open profile". The task waits for the stack AND the native dismissals.
test("navigation waits for every stacked pop-up, then for each native dismissal to report", () => {
  const { t, stack, dismissals } = setup();
  let teamOpen = true;
  let pqvOpen = true;
  stack.open({ id: "team", kind: "sheet", title: "Team", dismiss: () => { teamOpen = false; } });
  stack.open({ id: "pqv", kind: "sheet", title: "Player", dismiss: () => { pqvOpen = false; } });
  let ran = 0;
  runAfterOverlaysClosed(stack, dismissals, () => (ran += 1), t.timers);
  assert.equal(teamOpen, false);
  assert.equal(pqvOpen, false);
  t.advance(1000);
  assert.equal(ran, 0, "still mounted: no navigation");
  stack.close("pqv");
  stack.close("team");
  dismissals.begin("pqv", true); // Modal kept mounted with visible=false: onDismiss will report
  dismissals.begin("team", true);
  t.advance(1200);
  assert.equal(ran, 0, "native dismissal still running: a slow phone is waited for, not guessed");
  dismissals.done("pqv");
  t.advance(100);
  assert.equal(ran, 0);
  dismissals.done("team");
  assert.equal(ran, 1, "navigates the moment the last one reports");
  t.advance(10000);
  assert.equal(ran, 1, "never twice");
});

test("an unmounted pop-up cannot report: the timer stands in", () => {
  const { t, stack, dismissals } = setup();
  stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
  let ran = 0;
  runAfterOverlaysClosed(stack, dismissals, () => (ran += 1), t.timers);
  stack.close("a");
  dismissals.begin("a", false);
  t.advance(DISMISS_FALLBACK_MS - 1);
  assert.equal(ran, 0);
  t.advance(1);
  assert.equal(ran, 1);
});

test("no pop-up and no dismissal in flight: it runs at once", () => {
  const { t, stack, dismissals } = setup();
  let ran = 0;
  runAfterOverlaysClosed(stack, dismissals, () => (ran += 1), t.timers);
  assert.equal(ran, 1);
});

test("a pop-up that ignores its dismiss does not strand the navigation", () => {
  const { t, stack, dismissals } = setup();
  stack.open({ id: "stuck", kind: "sheet", title: "Stuck", dismiss: () => {} });
  let ran = 0;
  runAfterOverlaysClosed(stack, dismissals, () => (ran += 1), t.timers);
  t.advance(OVERLAY_MAX_WAIT_MS);
  assert.equal(ran, 1);
});

test("cancel stops the navigation", () => {
  const { t, stack, dismissals } = setup();
  stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
  let ran = 0;
  const cancel = runAfterOverlaysClosed(stack, dismissals, () => (ran += 1), t.timers);
  cancel();
  stack.close("a");
  t.advance(OVERLAY_MAX_WAIT_MS * 2);
  assert.equal(ran, 0);
});

// The reverse order: an ordinary close of the top sheet must not re-present the covered one while the top is still leaving.
test("a covered sheet is held back until the top one's dismissal has reported", () => {
  const { t, dismissals } = setup();
  dismissals.begin("top", true);
  assert.equal(dismissals.pending(), 1);
  t.advance(DISMISS_FALLBACK_MS + 100);
  assert.equal(dismissals.pending(), 1, "a real signal is waited for past the stand-in time");
  dismissals.done("top");
  assert.equal(dismissals.pending(), 0);
  dismissals.begin("gone", true);
  t.advance(DISMISS_MAX_MS);
  assert.equal(dismissals.pending(), 0, "a signal that never comes is given up on");
});

test("SheetModal reports native dismissal and gates presenting on it", () => {
  const src = readFileSync("src/components/SwipeDismissSheet.tsx", "utf8");
  assert.match(src, /onDismiss=\{onModalDismiss\}/);
  assert.match(src, /nativeDismissals\.done\(dismissId\)/);
  assert.match(src, /nativeDismissals\.begin\(dismissId, true\)/); // visible toggled: Modal stays mounted, real signal
  assert.match(src, /nativeDismissals\.begin\(dismissId, false\)/); // unmounted: no signal possible
  assert.match(src, /const waiting = wantVisible && !shown\.current && nativeDismissals\.pending\(\) > 0;/);
});

// Sim team overview > player > "Open Full Profile": the owners hold their sheets mounted (HoldWhileClosing), so every Modal
// reports onDismiss and the navigation runs from the signal. These timers never fire: a timer-driven run would stay at 0.
test("Sim team overview > player > Open full profile navigates from the native signal, not a timer", () => {
  const micro: (() => void)[] = [];
  const never = { setTimeout: () => 0, clearTimeout: () => {}, defer: (fn: () => void) => micro.push(fn) };
  const stack = createOverlayStack();
  const dismissals = createNativeDismissals(never);
  stack.open({ id: "team", kind: "sheet", title: "Team", dismiss: () => {} });
  stack.open({ id: "pqv", kind: "sheet", title: "Player", dismiss: () => {} });
  let ran = 0;
  runAfterOverlaysClosed(stack, dismissals, () => (ran += 1), never);
  // Owners drop both; the held Modals hide (stack entries end, dismissals begin with a real signal).
  stack.close("pqv");
  stack.close("team");
  dismissals.begin("pqv", true);
  dismissals.begin("team", true);
  micro.splice(0).forEach((fn) => fn()); // the end of the effects batch
  assert.equal(ran, 0);
  dismissals.done("pqv");
  assert.equal(ran, 0);
  dismissals.done("team");
  assert.equal(ran, 1);
});

test("the stacked and navigating pop-ups are held until their Modal reports; simple sheets stay on the timer", () => {
  const hold = readFileSync("src/components/HoldWhileClosing.tsx", "utf8");
  assert.match(hold, /closing = !hasContent && held\.current != null/); // frozen: the last element, same position
  const sheet = readFileSync("src/components/SwipeDismissSheet.tsx", "utf8");
  assert.match(sheet, /hold\?\.dismissed\(\)/);
  assert.match(sheet, /!\(!nested && hold\?\.closing === true\)/);
  const wrapped: Record<string, number> = {
    "src/context/PlayerQuickViewContext.tsx": 1, // the player quick view (every real-league tap)
    "src/screens/GmGameScreen.tsx": 5, // Sim player, team, pick and "Sim to" sheets, and the week recap story
    "src/components/SimGameTrades.tsx": 2, // Sim player sheet from the trade picker, and the make-room sheet
  };
  for (const [file, count] of Object.entries(wrapped)) {
    assert.equal((readFileSync(file, "utf8").match(/<HoldWhileClosing>/g) ?? []).length, count, file);
  }
});

// Every route out of the quick view goes through the one path; nothing closes itself and navigates in the same tick.
test("the quick view leaves through one closeOverlaysThen path on all of its exits", () => {
  const src = readFileSync("src/components/PlayerQuickViewSheet.tsx", "utf8");
  assert.equal((src.match(/closeOverlaysThen\(/g) ?? []).length, 1);
  assert.equal((src.match(/leaveQuickView\(/g) ?? []).length, 4); // waivers, news, full profile, compare (the league actions hook gets it as onNavigate)
  assert.match(src, /onNavigate: leaveQuickView/);
  assert.doesNotMatch(src, /onClose\(\);\s*\n\s*if \(navigationRef\.isReady\(\)\)/);
  // Closing the pop-ups unmounts the sheet: its queued navigation must not be cancelled by that unmount.
  assert.doesNotMatch(src, /useEffect\(\(\) => \(\) => cancelLeave/);
  const actions = readFileSync("src/components/PlayerLeagueActions.tsx", "utf8");
  assert.doesNotMatch(actions, /onNavigate\(\);/);
});
