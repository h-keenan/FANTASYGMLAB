// Run with: node --experimental-strip-types --test src/lib/draftQueueSaver.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { createQueueSaver } from './draftQueueSaver.ts';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
function deferred() {
  let resolve!: (ok: boolean) => void;
  const promise = new Promise<boolean>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function setup(maxTries = 3) {
  const sends: { ids: string[]; d: ReturnType<typeof deferred> }[] = [];
  const saver = createQueueSaver({
    send: (ids) => {
      const d = deferred();
      sends.push({ ids, d });
      return d.promise;
    },
    onStatus: () => {},
    debounceMs: 5,
    retryMs: 5,
    maxTries,
  });
  return { sends, saver };
}

test('one save at a time, newest last; a late older answer never marks the newer queue saved', async () => {
  const { sends, saver } = setup();
  saver.markSaved([]);
  saver.request(['a']);
  await wait(20);
  saver.request(['a', 'b']);
  await wait(30);
  assert.equal(sends.length, 1);
  sends[0].d.resolve(true);
  await wait(2);
  assert.equal(saver.hasUnsaved(), true);
  await wait(20);
  assert.deepEqual(sends.map((s) => s.ids.join(',')), ['a', 'a,b']);
  sends[1].d.resolve(true);
  await wait(2);
  assert.equal(saver.hasUnsaved(), false);
  assert.equal(saver.status(), 'saved');
});

test('bounded tries, then failed, then Retry', async () => {
  const { sends, saver } = setup(2);
  saver.markSaved([]);
  saver.request(['a']);
  for (let i = 0; i < 2; i += 1) {
    await wait(20);
    sends[i].d.resolve(false);
    await wait(2);
  }
  await wait(40);
  assert.equal(sends.length, 2);
  assert.equal(saver.status(), 'failed');
  saver.retry();
  assert.equal(sends.length, 3);
  sends[2].d.resolve(true);
  await wait(2);
  assert.equal(saver.status(), 'saved');
});

test('dispose ignores a late answer and stops retrying', async () => {
  const { sends, saver } = setup();
  saver.markSaved([]);
  saver.request(['a']);
  await wait(20);
  saver.dispose();
  sends[0].d.resolve(false);
  await wait(40);
  assert.equal(sends.length, 1);
});
