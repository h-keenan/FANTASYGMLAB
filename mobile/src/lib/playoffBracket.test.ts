import test from 'node:test';
import assert from 'node:assert/strict';

import { isOutOfPlayoffs, matchupByeMessage, readPlayoffBracket } from './playoffBracket.ts';

test('reads a payload defensively and never guesses', () => {
  assert.deepEqual(readPlayoffBracket({ status: 'alive', round: 2, rounds: 3 }), { status: 'alive', round: 2, rounds: 3 });
  for (const bad of [null, undefined, 'x', 4, {}, { status: 'winning' }]) {
    assert.deepEqual(readPlayoffBracket(bad), { status: 'unknown', round: null, rounds: null });
  }
  assert.deepEqual(readPlayoffBracket({ status: 'bye', round: 0, rounds: 1.5 }), { status: 'bye', round: null, rounds: null });
});

test('flags only eliminated and consolation as out', () => {
  assert.equal(isOutOfPlayoffs({ status: 'eliminated' }), true);
  assert.equal(isOutOfPlayoffs({ status: 'consolation' }), true);
  for (const s of ['alive', 'bye', 'champion', 'unknown'] as const) assert.equal(isOutOfPlayoffs({ status: s }), false);
  assert.equal(isOutOfPlayoffs(null), false);
  assert.equal(isOutOfPlayoffs(undefined), false);
});

test('says bye only when the bracket says bye', () => {
  assert.equal(matchupByeMessage({ status: 'bye', round: 2, rounds: 3 }), 'Your seed earned a bye this round. Your first game is round 2.');
  assert.equal(matchupByeMessage({ status: 'bye', round: null, rounds: null }), 'Your seed earned a bye this round.');
  assert.match(matchupByeMessage({ status: 'eliminated', round: 1, rounds: 3 }), /out of the playoff bracket/);
  assert.match(matchupByeMessage({ status: 'consolation', round: null, rounds: 3 }), /out of the playoff bracket/);
  assert.match(matchupByeMessage({ status: 'champion', round: 3, rounds: 3 }), /won the championship/);
  for (const raw of [{ status: 'alive', round: 2, rounds: 3 }, { status: 'unknown' }, null, undefined]) {
    const msg = matchupByeMessage(raw);
    assert.equal(msg, "You're not paired against anyone this week.");
    assert.doesNotMatch(msg, /bye/i);
  }
});
