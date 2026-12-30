// Run with: node --experimental-strip-types --test src/lib/gmStanceStore.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createStanceStore, RETRY_AFTER_MS } from './gmStanceStore.ts';

type S = 'contend' | 'rebuild';
const strategyFor = (s: S | '') => (s === 'contend' ? 'win_now' : 'retool');

function setup(read: (id: string) => Promise<any>, write: (id: string, s: S) => Promise<unknown> = async () => ({})) {
  let clock = 1000;
  const store = createStanceStore<S, string>({ read, write, strategyFor, now: () => clock });
  return { store, tick: (ms: number) => (clock += ms) };
}

test('a load notifies subscribers and the entry changes identity', async () => {
  const { store } = setup(async () => ({ stance: 'contend', strategy: 'win_now' }));
  let calls = 0;
  store.subscribe(() => calls++);
  assert.equal(store.getEntry('a'), undefined);
  await store.load('a');
  assert.equal(store.getEntry('a')?.stance, 'contend');
  assert.equal(store.getEntry('a')?.isSet, true);
  assert.ok(calls >= 1);
});

test('concurrent loads share one request', async () => {
  let reads = 0;
  const { store } = setup(async () => {
    reads++;
    return { stance: '' };
  });
  await Promise.all([store.load('a'), store.load('a'), store.load('a')]);
  assert.equal(reads, 1);
  assert.equal(store.getEntry('a')?.isSet, false);
});

test('a failed read is not cached as not-set, and is retried only after the cooldown', async () => {
  let reads = 0;
  let fail = true;
  const { store, tick } = setup(async () => {
    reads++;
    if (fail) throw new Error('offline');
    return { stance: 'rebuild' };
  });
  await store.load('a');
  assert.equal(store.getEntry('a'), undefined);
  assert.equal(store.hasLoadFailed('a'), true);
  await store.load('a');
  assert.equal(reads, 1, 'no hammering inside the cooldown');
  tick(RETRY_AFTER_MS + 1);
  fail = false;
  await store.load('a');
  assert.equal(reads, 2);
  assert.equal(store.getEntry('a')?.stance, 'rebuild');
  assert.equal(store.hasLoadFailed('a'), false);
});

test('retryFailed re-reads failed leagues only', async () => {
  const reads: string[] = [];
  const { store, tick } = setup(async (id) => {
    reads.push(id);
    if (id === 'bad' && reads.filter((r) => r === 'bad').length === 1) throw new Error('x');
    return { stance: 'contend' };
  });
  await store.load('good');
  await store.load('bad');
  tick(RETRY_AFTER_MS + 1);
  store.retryFailed();
  await store.load('bad');
  assert.equal(store.getEntry('bad')?.stance, 'contend');
  assert.equal(reads.filter((r) => r === 'good').length, 1);
});

test('a pick made while a read is out wins over the read', async () => {
  let release: (v: any) => void = () => {};
  const { store } = setup(() => new Promise((resolve) => (release = resolve)));
  const loading = store.load('a');
  store.set('a', 'rebuild');
  release({ stance: 'contend' });
  await loading;
  assert.equal(store.getEntry('a')?.stance, 'rebuild');
});

test('a failed save puts the old value back and says so', async () => {
  const { store } = setup(async () => ({ stance: 'contend' }), async () => {
    throw new Error('nope');
  });
  await store.load('a');
  const failed: string[] = [];
  store.onSaveFailed((id) => failed.push(id));
  store.set('a', 'rebuild');
  assert.equal(store.getEntry('a')?.stance, 'rebuild');
  await new Promise((r) => setImmediate(r));
  assert.equal(store.getEntry('a')?.stance, 'contend');
  assert.deepEqual(failed, ['a']);
});

test('a failed save does not undo a newer pick', async () => {
  const rejects: Array<(e: Error) => void> = [];
  const { store } = setup(async () => ({ stance: '' }), () => new Promise((_, reject) => rejects.push(reject)));
  await store.load('a');
  store.set('a', 'contend');
  store.set('a', 'rebuild');
  rejects[0](new Error('first failed'));
  await new Promise((r) => setImmediate(r));
  assert.equal(store.getEntry('a')?.stance, 'rebuild');
});

test('a failed first save with nothing cached removes the optimistic entry', async () => {
  const { store } = setup(async () => ({}), async () => {
    throw new Error('x');
  });
  store.set('a', 'contend');
  await new Promise((r) => setImmediate(r));
  assert.equal(store.getEntry('a'), undefined);
});

test('a failed save made before the first read landed leaves the stance unknown and failed, so the retry offer shows', async () => {
  const { store } = setup(async () => ({ stance: '' }), async () => {
    throw new Error('nope');
  });
  store.set('a', 'rebuild');
  await new Promise((r) => setImmediate(r));
  assert.equal(store.getEntry('a'), undefined);
  assert.equal(store.hasLoadFailed('a'), true);
});

test('the Analyzer and Finder offer the retry when the team direction could not be read', async () => {
  for (const file of ['TradeAnalyzerScreen', 'TradeFinderScreen']) {
    const src = readFileSync(join(import.meta.dirname, `../screens/${file}.tsx`), 'utf8');
    assert.match(src, /<StanceUnreadStrip leagueId=\{leagueId\} \/>/, file);
  }
});
