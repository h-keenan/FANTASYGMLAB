import test from 'node:test';
import assert from 'node:assert/strict';
import { AFTER_FULL_DASHBOARD_TIMEOUT_MS, createAfterFullGate } from './afterFullDashboard.ts';

function fakeClock() {
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  return {
    timers,
    setTimer: (fn: () => void, ms: number) => {
      timers.set(next, { fn, ms });
      return next++;
    },
    clearTimer: (h: unknown) => void timers.delete(h as number),
    fire: () => [...timers.values()].forEach((t) => t.fn()),
  };
}
function counter() {
  let n = 0;
  return { fn: () => void n++, get count() { return n; } };
}

test('opens when the full pass settles', () => {
  const open = counter();
  const clock = fakeClock();
  const gate = createAfterFullGate(open.fn, clock);
  gate.arm();
  assert.equal(open.count, 0);
  gate.settle();
  assert.equal(open.count, 1);
  assert.equal(gate.isOpen(), true);
  assert.equal(clock.timers.size, 0);
});

test('opens on error the same way (settle is called on failure too), even if never armed', () => {
  const open = counter();
  createAfterFullGate(open.fn).settle();
  assert.equal(open.count, 1);
});

test('opens on the safety timeout, 8 s by default', () => {
  const open = counter();
  const clock = fakeClock();
  createAfterFullGate(open.fn, clock).arm();
  assert.equal([...clock.timers.values()][0].ms, AFTER_FULL_DASHBOARD_TIMEOUT_MS);
  assert.equal(AFTER_FULL_DASHBOARD_TIMEOUT_MS, 8000);
  clock.fire();
  assert.equal(open.count, 1);
});

test('never opens twice and arms only one clock', () => {
  const open = counter();
  const clock = fakeClock();
  const gate = createAfterFullGate(open.fn, clock);
  gate.arm();
  gate.arm();
  assert.equal(clock.timers.size, 1);
  gate.settle();
  gate.settle();
  clock.fire();
  gate.arm();
  assert.equal(open.count, 1);
});

test('does not open after dispose', () => {
  const open = counter();
  const clock = fakeClock();
  const gate = createAfterFullGate(open.fn, clock);
  gate.arm();
  gate.dispose();
  gate.settle();
  clock.fire();
  assert.equal(open.count, 0);
});
