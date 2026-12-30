import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lastLeagueVersion, notifyLastLeagueChanged, subscribeLastLeague } from './lastLeagueStore.ts';

test('last league: every subscriber hears a change once, the version moves, and an unsubscribed one hears nothing', () => {
  let a = 0;
  let b = 0;
  const offA = subscribeLastLeague(() => (a += 1));
  const offB = subscribeLastLeague(() => (b += 1));
  const v = lastLeagueVersion();
  notifyLastLeagueChanged();
  offB();
  notifyLastLeagueChanged();
  offA();
  notifyLastLeagueChanged();
  assert.deepEqual([a, b, lastLeagueVersion() - v], [2, 1, 3]);
});

test('last league: a throwing subscriber does not stop the others', () => {
  let heard = 0;
  const offBad = subscribeLastLeague(() => {
    throw new Error('boom');
  });
  const offGood = subscribeLastLeague(() => (heard += 1));
  notifyLastLeagueChanged();
  offBad();
  offGood();
  assert.equal(heard, 1);
});
