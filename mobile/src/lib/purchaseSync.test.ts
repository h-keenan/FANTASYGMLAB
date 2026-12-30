import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ensureIdentity, followUpAfterSync, requestPurchaseSync, shouldSyncPurchases, syncWithRetry, type SyncDeps, type SyncOutcome } from './purchaseSync.ts';

const noWait = async () => {};

test('identity: already the signed-in user, no logIn', async () => {
  let logIns = 0;
  const ok = await ensureIdentity({ expected: 'u1', getAppUserID: async () => 'u1', logIn: async () => { logIns += 1; }, wait: noWait });
  assert.equal(ok, true);
  assert.equal(logIns, 0);
});

test('identity: an anonymous id is logged in before a purchase', async () => {
  let current = '$RCAnonymousID:abc';
  const ok = await ensureIdentity({ expected: 'u1', getAppUserID: async () => current, logIn: async (id) => { current = id; }, wait: noWait });
  assert.equal(ok, true);
  assert.equal(current, 'u1');
});

test('identity: logIn failing twice is retried and then succeeds', async () => {
  let current = '$RCAnonymousID:abc';
  let calls = 0;
  const ok = await ensureIdentity({
    expected: 'u1',
    getAppUserID: async () => current,
    logIn: async (id) => {
      calls += 1;
      if (calls < 3) throw new Error('network');
      current = id;
    },
    wait: noWait,
  });
  assert.equal(ok, true);
  assert.equal(calls, 3);
});

test('identity: gives up (false) when it never matches, and never throws', async () => {
  const ok = await ensureIdentity({ expected: 'u1', getAppUserID: async () => 'other', logIn: async () => { throw new Error('x'); }, wait: noWait });
  assert.equal(ok, false);
});

test('sync is only asked for when the store says Pro and the server says Free', () => {
  assert.equal(shouldSyncPurchases({ storeTier: 'pro', serverPlan: 'free' }), true);
  assert.equal(shouldSyncPurchases({ storeTier: 'front_office', serverPlan: 'free' }), true);
  assert.equal(shouldSyncPurchases({ storeTier: 'pro', serverPlan: 'pro' }), false);
  assert.equal(shouldSyncPurchases({ storeTier: 'pro', serverPlan: 'premium' }), false);
  assert.equal(shouldSyncPurchases({ storeTier: 'free', serverPlan: 'free' }), false);
  assert.equal(shouldSyncPurchases({ storeTier: 'pro', serverPlan: null }), true);
});

function deps(response: { ok: boolean; body: unknown } | Error): SyncDeps & { calls: Array<{ url: string; init: { method: string; headers: Record<string, string>; body: string } }> } {
  const calls: Array<{ url: string; init: { method: string; headers: Record<string, string>; body: string } }> = [];
  return {
    calls,
    supabaseUrl: 'https://proj.supabase.test/',
    anonKey: 'anon',
    accessToken: 'jwt',
    fetchFn: async (url, init) => {
      calls.push({ url, init });
      if (response instanceof Error) throw response;
      return { ok: response.ok, json: async () => response.body };
    },
  };
}

test('sync request: signed-in token, empty body, no user id from the client', async () => {
  const d = deps({ ok: true, body: { ok: true, is_pro: true, reason: 'synced' } });
  const out = await requestPurchaseSync(d);
  assert.deepEqual(out, { reached: true, isPro: true, reason: 'synced' });
  assert.equal(d.calls[0].url, 'https://proj.supabase.test/functions/v1/sync-purchases');
  assert.equal(d.calls[0].init.headers.Authorization, 'Bearer jwt');
  assert.equal(d.calls[0].init.body, '{}');
});

test('sync request: errors are reported, never thrown', async () => {
  assert.deepEqual(await requestPurchaseSync(deps(new Error('offline'))), { reached: false, isPro: false, reason: 'network' });
  assert.deepEqual(await requestPurchaseSync(deps({ ok: false, body: { code: 'rate_limited' } })), { reached: false, isPro: false, reason: 'http_error' });
  assert.deepEqual(await requestPurchaseSync(deps({ ok: true, body: { is_pro: false, reason: 'not_applied' } })), { reached: true, isPro: false, reason: 'not_applied' });
});

test('sync retries once when the server could not be reached', async () => {
  let runs = 0;
  const out = await syncWithRetry(async () => {
    runs += 1;
    return runs === 1 ? { reached: false, isPro: false, reason: 'network' } : { reached: true, isPro: true, reason: 'synced' };
  }, noWait);
  assert.equal(runs, 2);
  assert.equal(out.isPro, true);
  let reachedRuns = 0;
  await syncWithRetry(async () => { reachedRuns += 1; return { reached: true, isPro: false, reason: 'not_applied' }; }, noWait);
  assert.equal(reachedRuns, 1);
});

test('follow-up wording: unlocked, still unlocking (retry), or plainly locked', () => {
  const o = (reached: boolean, isPro: boolean): SyncOutcome => ({ reached, isPro, reason: '' });
  assert.equal(followUpAfterSync(o(true, true)), 'unlocked');
  assert.equal(followUpAfterSync(o(false, false)), 'unlocking');
  assert.equal(followUpAfterSync(o(true, false)), 'still_locked');
});
