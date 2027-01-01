import assert from 'node:assert/strict';
import test from 'node:test';

import { countText, founderBlocks, isReportAvailable, NOT_AVAILABLE, NOT_TRACKED } from './founderAnalyticsBlocks.ts';

const report = {
  audience: { windows: { dau: { unique_visitors: 1 }, wau: { unique_visitors: 2 }, mau: { unique_visitors: 3 } } },
  onboarding_conversion: {
    steps: [
      { step: 'visit', label: 'Visited (any event)', in_chain: true, persons: 3, pct_of_previous: null },
      { step: 'signup_completed', label: 'Completed sign-up', in_chain: false, persons: 2, pct_of_previous: null },
    ],
    auth_signups: { available: false, reason: 'x', new_permanent_accounts: null },
    imports: { by_provider: {} },
    platforms: { web: { events: 0, persons: 0 } },
  },
  data_freshness: { read_source: 'local_jsonl', overall: { age_seconds: null }, groups: {} },
};

test('blocks cover audience, funnel, sign-ups, imports, platform and freshness', () => {
  const keys = founderBlocks(report).map((b) => b.key);
  assert.deepEqual(keys, ['audience', 'funnel', 'signups', 'imports', 'platforms', 'freshness']);
});

test('sign-up sits beside the chain and an unreadable Auth count is Not available', () => {
  const blocks = founderBlocks(report);
  const funnel = blocks.find((b) => b.key === 'funnel')!;
  assert.ok(funnel.rows.some((r) => r.label.includes('measured on its own')));
  assert.equal(blocks.find((b) => b.key === 'signups')!.rows[0].value, NOT_AVAILABLE);
});

test('counts read Not tracked or Not available, never 0', () => {
  assert.equal(countText({ count: null, status: 'not_tracked' }), NOT_TRACKED);
  assert.equal(countText({ count: null, available: false }), NOT_AVAILABLE);
  assert.equal(countText({ count: 0 }), '0');
});

test('a failed read yields no blocks', () => {
  assert.equal(isReportAvailable({ available: false }), false);
  assert.deepEqual(founderBlocks({ available: false }), []);
});
