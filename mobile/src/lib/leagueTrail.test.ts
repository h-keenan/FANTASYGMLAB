import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { popTrail, pushTrail, TRAIL_MAX } from './leagueTrail.ts';

const a = { leagueId: 'a', leagueName: 'A' };
const b = { leagueId: 'b', leagueName: 'B' };
const c = { leagueId: 'c', leagueName: 'C' };

test('opening another league remembers the one you left; Back returns to it', () => {
  const trail = pushTrail(undefined, a, 'b');
  assert.deepEqual(trail, [a]);
  assert.deepEqual(popTrail(trail), { to: a, rest: [] });
  assert.equal(popTrail([]), null);
  assert.equal(popTrail(undefined), null);
});

test('hopping A to B to C then back walks back through B and A', () => {
  const atB = pushTrail(undefined, a, 'b');
  const atC = pushTrail(atB, b, 'c');
  assert.deepEqual(atC, [a, b]);
  const first = popTrail(atC)!;
  assert.deepEqual(first.to, b);
  assert.deepEqual(popTrail(first.rest)!.to, a);
});

test('the trail never repeats a league and never grows past the cap', () => {
  assert.deepEqual(pushTrail([a, b], c, 'a'), [b, c]);
  let trail = pushTrail(undefined, a, 'x');
  for (const id of ['1', '2', '3', '4', '5']) trail = pushTrail(trail, { leagueId: id, leagueName: id }, 'y');
  assert.equal(trail.length, TRAIL_MAX);
});

test('Today wires Other leagues through the trail, swapping the screen and handling Back', () => {
  const source = readFileSync(join(import.meta.dirname, '../screens/DashboardScreen.tsx'), 'utf8');
  assert.match(source, /navigation\.replace\('Dashboard', \{ leagueId: row\.id, leagueName: row\.name, cameFrom: pushTrail/);
  assert.match(source, /popTrail\(/);
  assert.match(source, /beforeRemove/);
});
