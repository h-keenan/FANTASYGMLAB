import assert from 'node:assert/strict';
import test from 'node:test';

import { peekPendingJoin, setPendingJoin, takePendingJoin } from './pendingJoin.ts';

test('a pending join is taken once and holds only the code and team name', () => {
  assert.equal(peekPendingJoin(), null);
  setPendingJoin({ code: 'K7M2QX', teamName: 'Waffle Kings' });
  assert.deepEqual(Object.keys(peekPendingJoin()!).sort(), ['code', 'teamName']);
  assert.deepEqual(takePendingJoin(), { code: 'K7M2QX', teamName: 'Waffle Kings' });
  assert.equal(takePendingJoin(), null);
});

test('the lobby ask is carried only when it was made, and is gone once taken', () => {
  setPendingJoin({ code: 'ABC234', teamName: '', lobby: true });
  assert.equal(takePendingJoin()?.lobby, true);
  setPendingJoin({ code: 'ABC234', teamName: '' });
  assert.equal(takePendingJoin()?.lobby, undefined);
  assert.equal(peekPendingJoin(), null);
});
