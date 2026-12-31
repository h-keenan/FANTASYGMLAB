import assert from 'node:assert/strict';
import test from 'node:test';

import { flushPendingExperienceLevel, saveSetupExperienceLevel } from './pendingExperienceLevel.ts';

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

test('treats a save that answers ok:false as failed and keeps the pending value', async () => {
  const { d, calls } = deps({
    save: async () => ({ ok: false }),
  });
  assert.deepEqual(await flushPendingExperienceLevel(d as never), { status: 'failed' });
  assert.equal(calls.clear, 0);
});

function setupDeps(save: () => Promise<unknown>) {
  const kept: string[] = [];
  let forgotten = 0;
  return {
    kept,
    forgotten: () => forgotten,
    deps: {
      save,
      keep: (level: string) => {
        kept.push(level);
      },
      forget: () => {
        forgotten += 1;
      },
    },
  };
}

test('setup: clears anything kept after a save that worked', async () => {
  const t = setupDeps(async () => ({ ok: true }));
  assert.equal(await saveSetupExperienceLevel('beginner', t.deps as never), 'saved');
  assert.deepEqual(t.kept, []);
  assert.equal(t.forgotten(), 1);
});

test('setup: keeps the answer when the save is rejected', async () => {
  const t = setupDeps(async () => {
    throw new Error('offline');
  });
  assert.equal(await saveSetupExperienceLevel('new_to_fantasy', t.deps as never), 'kept');
  assert.deepEqual(t.kept, ['new_to_fantasy']);
  assert.equal(t.forgotten(), 0);
});

test('setup: keeps the answer when the save answers ok:false', async () => {
  const t = setupDeps(async () => ({ ok: false }));
  assert.equal(await saveSetupExperienceLevel('new_to_fantasy', t.deps as never), 'kept');
  assert.deepEqual(t.kept, ['new_to_fantasy']);
});
