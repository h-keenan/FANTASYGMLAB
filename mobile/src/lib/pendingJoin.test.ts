import assert from 'node:assert/strict';
import test from 'node:test';

import { attachJoinStore, forgetPendingJoin, JOIN_INTENT_TTL_MS, peekPendingJoin, restorePendingJoin, setPendingJoin, takePendingJoin } from './pendingJoin.ts';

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

function fakeStore() {
  const box: { value: string | null } = { value: null };
  attachJoinStore({
    get: async () => box.value,
    set: async (v) => {
      box.value = v;
    },
    remove: async () => {
      box.value = null;
    },
  });
  return box;
}

test('a lobby ask is kept on the device as code and time only, and survives the app being ended for an hour', async () => {
  const box = fakeStore();
  const t0 = 1_000_000;
  setPendingJoin({ code: 'ABC234', teamName: 'Waffle Kings', lobby: true }, t0);
  await Promise.resolve();
  assert.deepEqual(JSON.parse(box.value as string), { code: 'ABC234', at: t0 });
  forgetPendingJoin(); // the app was ended: memory is gone
  assert.equal(peekPendingJoin(), null);
  await restorePendingJoin(t0 + JOIN_INTENT_TTL_MS - 1);
  assert.deepEqual(peekPendingJoin(), { code: 'ABC234', teamName: '', lobby: true });
  takePendingJoin(); // used: gone from memory and from the device
  await Promise.resolve();
  assert.equal(box.value, null);
  await restorePendingJoin(t0);
  assert.equal(peekPendingJoin(), null);
});

test('an expired or unreadable ask is not restored and is removed; a plain join is never kept', async () => {
  const box = fakeStore();
  setPendingJoin({ code: 'ABC234', teamName: '', lobby: true }, 5);
  await Promise.resolve();
  forgetPendingJoin();
  await restorePendingJoin(5 + JOIN_INTENT_TTL_MS + 1);
  assert.equal(peekPendingJoin(), null);
  assert.equal(box.value, null);
  box.value = 'not json';
  await restorePendingJoin();
  assert.equal(peekPendingJoin(), null);
  assert.equal(box.value, null);
  setPendingJoin({ code: 'ABC234', teamName: 'x' });
  await Promise.resolve();
  assert.equal(box.value, null);
  takePendingJoin();
});

test('after sign-out or a different account nothing is restored for the next person', async () => {
  const box = fakeStore();
  setPendingJoin({ code: 'ABC234', teamName: '', lobby: true }, 10);
  await Promise.resolve();
  forgetPendingJoin(); // the account reset
  box.value = null; // the purge removed the key
  await restorePendingJoin(11);
  assert.equal(peekPendingJoin(), null);
});
