// Run with: node --experimental-strip-types --test src/lib/dashboardLoad.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';

import { setCurrentAuthScopeUserId } from './authScope.ts';
import { queryKeys } from './queryKeys.ts';
import { dashboardStaleTime, loadDashboard, prefetchLastLeagueDashboard } from './dashboardLoad.ts';

const page = (extra: Record<string, unknown> = {}) =>
  ({ ok: true, items: [{ id: 'a' }], quiet: false, ...extra }) as never;

test('loadDashboard: paints the lighter first pass into the cache, then returns the full response', async () => {
  setCurrentAuthScopeUserId('u1');
  const client = new QueryClient();
  const calls: unknown[] = [];
  const full = page({ full: true });
  const result = await loadDashboard(client, async (_id, opts) => {
    calls.push(opts);
    if (opts.deferTradeIdeas) {
      assert.ok(client.getQueryData(queryKeys.dashboard('L', 'Dynasty')) === undefined);
      return page({ trade_ideas_deferred: true });
    }
    assert.ok(client.getQueryData(queryKeys.dashboard('L', 'Dynasty')), 'first pass was painted before the full call');
    return full;
  }, 'L', 'Dynasty');
  assert.equal(result, full);
  assert.equal(calls.length, 2);
});

test('loadDashboard: a quiet first pass is not painted, and a cached full response is not overwritten', async () => {
  setCurrentAuthScopeUserId('u1');
  const client = new QueryClient();
  await loadDashboard(client, async (_id, opts) => (opts.deferTradeIdeas ? page({ trade_ideas_deferred: true, quiet: true }) : page()), 'L', 'Dynasty');
  assert.equal(client.getQueryData(queryKeys.dashboard('L', 'Dynasty')), undefined);

  const cached = page({ cached: true });
  client.setQueryData(queryKeys.dashboard('L', 'Dynasty'), cached);
  await loadDashboard(client, async (_id, opts) => (opts.deferTradeIdeas ? page({ trade_ideas_deferred: true }) : page()), 'L', 'Dynasty');
  assert.equal(client.getQueryData(queryKeys.dashboard('L', 'Dynasty')), cached);
});

test('loadDashboard: a failed full call falls back to the cache, or rethrows when there is none', async () => {
  setCurrentAuthScopeUserId('u1');
  const client = new QueryClient();
  const fetcher = async (_id: string, opts: { lens: string; deferTradeIdeas?: boolean }) => {
    if (opts.deferTradeIdeas) return page({ trade_ideas_deferred: true, quiet: true });
    throw new Error('boom');
  };
  await assert.rejects(loadDashboard(client, fetcher, 'L', 'Dynasty'), /boom/);
  const cached = page({ cached: true });
  client.setQueryData(queryKeys.dashboard('L', 'Dynasty'), cached);
  assert.equal(await loadDashboard(client, fetcher, 'L', 'Dynasty'), cached);
});

test('prefetchLastLeagueDashboard: fills the Today cache key, skips a missing id, never throws', async () => {
  setCurrentAuthScopeUserId('u1');
  const client = new QueryClient();
  let n = 0;
  await prefetchLastLeagueDashboard(client, async () => { n += 1; return page(); }, null, 'Dynasty');
  assert.equal(n, 0);
  await prefetchLastLeagueDashboard(client, async () => { n += 1; return page({ filled: true }); }, 'L', 'Dynasty');
  assert.deepEqual((client.getQueryData(queryKeys.dashboard('L', 'Dynasty')) as { filled?: boolean }).filled, true);
  await prefetchLastLeagueDashboard(new QueryClient(), async () => { throw new Error('x'); }, 'M', 'Dynasty');
});

test('prefetchLastLeagueDashboard: fresh data is not refetched (Today then joins or reuses the entry)', async () => {
  setCurrentAuthScopeUserId('u1');
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });
  client.setQueryData(queryKeys.dashboard('L', 'Dynasty'), page());
  let n = 0;
  await prefetchLastLeagueDashboard(client, async () => { n += 1; return page(); }, 'L', 'Dynasty');
  assert.equal(n, 0);
});

test('prefetchLastLeagueDashboard: without a remembered lens the warm-up is skipped, never read with a guessed one', async () => {
  setCurrentAuthScopeUserId('u1');
  let n = 0;
  await prefetchLastLeagueDashboard(new QueryClient(), async () => { n += 1; return page(); }, 'L', null);
  assert.equal(n, 0);
});

test('loadDashboard: sends the lens it was given on both reads', async () => {
  setCurrentAuthScopeUserId('u1');
  const seen: string[] = [];
  await loadDashboard(new QueryClient(), async (_id, opts) => {
    seen.push(opts.lens);
    return opts.deferTradeIdeas ? page({ trade_ideas_deferred: true }) : page();
  }, 'L', 'Non-Dynasty');
  assert.deepEqual(seen, ['Non-Dynasty', 'Non-Dynasty']);
});

test('dashboardStaleTime: a first pass left without trade ideas is never fresh', () => {
  assert.equal(dashboardStaleTime({ trade_ideas_deferred: true }, 30_000), 0);
  assert.equal(dashboardStaleTime({ trade_ideas_deferred: false }, 30_000), 30_000);
  assert.equal(dashboardStaleTime(undefined, 30_000), 30_000);
});
