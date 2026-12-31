import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createLatePlanWatcher } from './latePlanChange.ts';

function setup(syncImpl: () => Promise<unknown> = async () => ({ isPro: true })) {
  const calls: string[] = [];
  const watcher = createLatePlanWatcher({
    sync: async () => {
      calls.push('sync');
      return syncImpl();
    },
    announce: () => calls.push('announce'),
  });
  return { watcher, calls };
}

test('an Ask to Buy approval that arrives later unlocks Pro: sync first, then announce, no restart', async () => {
  const { watcher, calls } = setup();
  watcher.seed('free');
  assert.equal(await watcher.onTier('pro'), true);
  assert.deepEqual(calls, ['sync', 'announce']);
});

test('still announces when the server cannot be reached', async () => {
  const { watcher, calls } = setup(async () => {
    throw new Error('offline');
  });
  watcher.seed('free');
  assert.equal(await watcher.onTier('pro'), true);
  assert.deepEqual(calls, ['sync', 'announce']);
});

test('nothing happens for Pro at start-up, for an unchanged tier, or after a purchase the app already handled', async () => {
  const startup = setup();
  startup.watcher.seed('pro');
  assert.equal(await startup.watcher.onTier('pro'), false);

  const same = setup();
  same.watcher.seed('free');
  assert.equal(await same.watcher.onTier('free'), false);

  const handled = setup();
  handled.watcher.seed('free');
  handled.watcher.record('pro');
  assert.equal(await handled.watcher.onTier('pro'), false);
  assert.deepEqual([...startup.calls, ...same.calls, ...handled.calls], []);
});

test('the first value seen is never announced', async () => {
  const { watcher, calls } = setup();
  assert.equal(await watcher.onTier('pro'), false);
  assert.deepEqual(calls, []);
});

test('a lapse to Free and a later approval announces again', async () => {
  const { watcher, calls } = setup();
  watcher.seed('pro');
  await watcher.onTier('free');
  assert.equal(await watcher.onTier('pro'), true);
  assert.deepEqual(calls, ['sync', 'announce']);
});
