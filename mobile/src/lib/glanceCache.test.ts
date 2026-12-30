// Run with: node --experimental-strip-types --test src/lib/glanceCache.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GLANCE_CACHE_KEY,
  GLANCE_CACHE_MAX_AGE_MS,
  GLANCE_SKELETON_CAP,
  createGlanceCache,
  glanceAfterRefresh,
  glanceSkeletonCount,
  type GlanceStore,
} from './glanceCache.ts';

const resp = (n: number, extra: Record<string, unknown> = {}) =>
  ({ ok: true, is_premium: true, lens: 'Dynasty', leagues: Array.from({ length: n }, (_, i) => ({ league_id: `L${i}` })), failed_leagues: [], upsell: null, cache_ttl_seconds: 180, ...extra }) as never;

function memStore(): GlanceStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(k) { return data.get(k) ?? null; },
    async set(k, v) { data.set(k, v); },
    async remove(k) { data.delete(k); },
  };
}

test('glanceSkeletonCount: one per saved league, at least 1, capped', () => {
  assert.equal(glanceSkeletonCount(4), 4);
  assert.equal(glanceSkeletonCount(0), 1);
  assert.equal(glanceSkeletonCount(NaN), 1);
  assert.equal(glanceSkeletonCount(50), GLANCE_SKELETON_CAP);
});

test('refresh persists a good result and a new session restores it without fetching', async () => {
  const store = memStore();
  let user: string | null = 'u1';
  let t = 1000;
  const a = createGlanceCache({ store, fetchGlance: async () => resp(2), getUserId: () => user, now: () => t });
  assert.equal(a.peek(), null);
  await a.refresh();
  assert.equal(a.peek()?.data.leagues.length, 2);
  assert.equal(a.peek()?.savedAt, 1000);

  let fetches = 0;
  const b = createGlanceCache({ store, fetchGlance: async () => { fetches += 1; return resp(2); }, getUserId: () => user, now: () => t });
  assert.equal(b.peek(), null, 'fresh process has no memory copy');
  const restored = await b.restore();
  assert.equal(restored?.data.leagues.length, 2);
  assert.equal(b.peek()?.userId, 'u1');
  assert.equal(fetches, 0);
});

test('another user never sees the cached glance', async () => {
  const store = memStore();
  let user: string | null = 'u1';
  const c = createGlanceCache({ store, fetchGlance: async () => resp(3), getUserId: () => user });
  await c.refresh();
  user = 'u2';
  assert.equal(c.peek(), null);
  assert.equal(await c.restore(), null);
  user = null;
  assert.equal(c.peek(), null);
});

test('entries older than the max age are discarded', async () => {
  const store = memStore();
  let t = 0;
  const c = createGlanceCache({ store, fetchGlance: async () => resp(2), getUserId: () => 'u1', now: () => t });
  await c.refresh();
  t = GLANCE_CACHE_MAX_AGE_MS + 1;
  assert.equal(c.peek(), null);
  const d = createGlanceCache({ store, fetchGlance: async () => resp(2), getUserId: () => 'u1', now: () => t });
  assert.equal(await d.restore(), null);
});

test('upsell, empty and failed fetches never replace a good copy', async () => {
  const store = memStore();
  let next: () => Promise<never> = async () => resp(2);
  const c = createGlanceCache({ store, fetchGlance: () => next(), getUserId: () => 'u1' });
  await c.refresh();
  const good = store.data.get(GLANCE_CACHE_KEY);
  next = async () => resp(0);
  await c.refresh();
  next = async () => resp(2, { is_premium: false });
  await c.refresh();
  next = async () => { throw new Error('boom'); };
  await assert.rejects(c.refresh());
  assert.equal(store.data.get(GLANCE_CACHE_KEY), good);
  assert.equal(c.peek()?.data.leagues.length, 2);
});

test('concurrent refreshes share one request; a later one starts fresh', async () => {
  let calls = 0;
  const c = createGlanceCache({ store: memStore(), fetchGlance: async () => { calls += 1; return resp(2); }, getUserId: () => 'u1' });
  const [x, y] = await Promise.all([c.refresh(), c.refresh()]);
  assert.equal(x, y);
  assert.equal(calls, 1);
  await c.refresh();
  assert.equal(calls, 2);
});

test('corrupt storage and reset are safe', async () => {
  const store = memStore();
  store.data.set(GLANCE_CACHE_KEY, '{not json');
  const c = createGlanceCache({ store, fetchGlance: async () => resp(2), getUserId: () => 'u1' });
  assert.equal(await c.restore(), null);
  await c.refresh();
  c.reset();
  assert.equal(c.peek(), null);
});

test('glanceAfterRefresh: a refresh where every league failed keeps the last good cards, any other answer replaces them', () => {
  const good = resp(3);
  const allFailed = resp(0, { failed_leagues: [{ league_id: 'L0', league_name: 'A', reason: 'unavailable' }] });
  const empty = resp(0);
  const fewer = resp(2);
  assert.deepEqual(glanceAfterRefresh(good, allFailed), { data: good, failed: true });
  assert.deepEqual(glanceAfterRefresh(null, allFailed), { data: allFailed, failed: true });
  assert.deepEqual(glanceAfterRefresh(good, empty), { data: empty, failed: false });
  assert.deepEqual(glanceAfterRefresh(good, fewer), { data: fewer, failed: false });
});
