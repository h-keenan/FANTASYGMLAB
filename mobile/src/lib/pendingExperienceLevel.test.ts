import assert from 'node:assert/strict';
import test from 'node:test';

import { flushPendingExperienceLevel } from './pendingExperienceLevel.ts';

function deps(over: Record<string, unknown> = {}) {
  const calls = { save: [] as string[], clear: 0 };
  return {
    calls,
    d: {
      serverLevel: null as unknown,
      read: () => 'beginner' as unknown,
      clear: () => {
        calls.clear += 1;
      },
      save: async (level: string) => {
        calls.save.push(level);
      },
      ...over,
    },
  };
}

test('saves a pending level for an unanswered account, then clears it', async () => {
  const { d, calls } = deps();
  assert.deepEqual(await flushPendingExperienceLevel(d as never), { status: 'saved', level: 'beginner' });
  assert.deepEqual(calls.save, ['beginner']);
  assert.equal(calls.clear, 1);
});

test('does nothing when nothing is pending', async () => {
  const { d, calls } = deps({ read: () => null });
  assert.deepEqual(await flushPendingExperienceLevel(d as never), { status: 'none' });
  assert.equal(calls.save.length, 0);
});

test('never overwrites a server level', async () => {
  const { d, calls } = deps({ serverLevel: 'advanced' });
  assert.deepEqual(await flushPendingExperienceLevel(d as never), { status: 'kept_server' });
  assert.equal(calls.save.length, 0);
  assert.equal(calls.clear, 1);
});

test('keeps the pending value when the save fails', async () => {
  const { d, calls } = deps({
    save: async () => {
      throw new Error('offline');
    },
  });
  assert.deepEqual(await flushPendingExperienceLevel(d as never), { status: 'failed' });
  assert.equal(calls.clear, 0);
});
