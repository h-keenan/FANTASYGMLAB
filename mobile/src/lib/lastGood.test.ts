import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { nextHeld, shownAnswer, type Held } from './lastGood.ts';

test('week 5 loaded, week 4 fails: week 5 stays, marked as held back', () => {
  let held: Held<string> = nextHeld<string>(null, 'L1', 'week 5', false);
  held = nextHeld(held, 'L1', 'week 5', true); // week 4 loading: the placeholder is not an answer
  held = nextHeld<string>(held, 'L1', undefined, false); // week 4 failed: React Query drops the placeholder
  assert.deepEqual(shownAnswer<string>(held, 'L1', undefined), { data: 'week 5', heldBack: true });
});

test('another league never sees the held answer', () => {
  const held = nextHeld<string>(null, 'L1', 'week 5', false);
  assert.deepEqual(shownAnswer<string>(held, 'L2', undefined), { data: undefined, heldBack: false });
});

test('a late good answer replaces the held one, and an unchanged answer keeps the same object', () => {
  const first = nextHeld<string>(null, 'L1', 'week 5', false);
  assert.equal(nextHeld(first, 'L1', 'week 5', false), first);
  const second = nextHeld(first, 'L1', 'week 4', false);
  assert.deepEqual(shownAnswer<string>(second, 'L1', undefined), { data: 'week 4', heldBack: true });
});

test('both recap pages hold the last good week through a failure', () => {
  for (const file of ['LeagueRecapPanel.tsx', 'RoundupPanel.tsx']) {
    assert.match(readFileSync(resolve(process.cwd(), 'src/components', file), 'utf8'), /useLastGood\(leagueId, /);
  }
});
