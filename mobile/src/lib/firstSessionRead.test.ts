import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFirstSession } from './firstSessionRead.ts';

type S = { id: string };
const never = () => new Promise<{ data: { session: S | null } }>(() => {});

test('a session read that never answers does not hold the start: the saved sign-in is used', async () => {
  const r = await readFirstSession<S>({ getSession: never, readStored: async () => ({ id: 'a' }), deadlineMs: 20 });
  assert.deepEqual(r.session, { id: 'a' });
  assert.ok(r.late);
});

test('a slow read with no saved sign-in starts signed out, never hangs', async () => {
  const r = await readFirstSession<S>({ getSession: never, readStored: async () => null, deadlineMs: 20 });
  assert.equal(r.session, null);
});

test('a session that arrives after the deadline is handed back for takeover', async () => {
  let resolve!: (v: { data: { session: S | null } }) => void;
  const slow = new Promise<{ data: { session: S | null } }>((res) => (resolve = res));
  const r = await readFirstSession<S>({ getSession: () => slow, readStored: async () => ({ id: 'a' }), deadlineMs: 20 });
  resolve({ data: { session: { id: 'b' } } });
  assert.deepEqual(await r.late, { id: 'b' });
});

test('a fast answer is used as is, and a failed read falls back to the saved sign-in', async () => {
  const fast = await readFirstSession<S>({ getSession: async () => ({ data: { session: { id: 'c' } } }), readStored: async () => ({ id: 'a' }) });
  assert.deepEqual(fast.session, { id: 'c' });
  assert.equal(fast.late, null);
  const failed = await readFirstSession<S>({ getSession: async () => { throw new Error('x'); }, readStored: async () => ({ id: 'a' }) });
  assert.deepEqual(failed.session, { id: 'a' });
});

test('a hanging saved-sign-in read cannot hold the start either', async () => {
  const r = await readFirstSession<S>({ getSession: async () => ({ data: { session: null } }), readStored: () => new Promise(() => {}) });
  assert.equal(r.session, null);
});
