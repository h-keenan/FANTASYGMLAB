import assert from 'node:assert/strict';
import test from 'node:test';

import { PAYWALL_HERO_SUB, PAYWALL_HERO_TITLE } from './paywallCopy.ts';
import { FALLBACK_PREMIUM_COMPARISON } from './premiumComparison.ts';
import { PRO_PAGE_COPY, haveRows, moreRowsStartOpen, lowerFirst, planNote, proGroups, proRowView, savingBadge } from './proPageView.ts';

test('lowercases the Free line but leaves acronyms and digits', () => {
  assert.equal(lowerFirst('Top 4'), 'top 4');
  assert.equal(lowerFirst('Priority Adds'), 'priority adds');
  assert.equal(lowerFirst('FAAB only'), 'FAAB only');
  assert.equal(lowerFirst('3 players'), '3 players');
  assert.deepEqual(proRowView({ key: 'k', label: 'Today', free: 'Top 4', pro: 'Your full briefing' }), {
    key: 'k',
    title: 'Today',
    freeLine: 'Free: top 4',
    proText: 'Your full briefing',
  });
});

test('groups the weekly decisions first, the rest in server order', () => {
  const groups = proGroups(FALLBACK_PREMIUM_COMPARISON);
  assert.deepEqual(groups.map((g) => g.key), ['weekly', 'more']);
  assert.deepEqual(groups[0].rows.map((r) => r.key), ['next_moves', 'trade_hub', 'waivers']);
  assert.deepEqual(groups[1].rows.map((r) => r.key), ['gm_targets', 'league_pulse', 'leagues']);
  assert.equal(haveRows(FALLBACK_PREMIUM_COMPARISON).length, FALLBACK_PREMIUM_COMPARISON.length);
  assert.deepEqual(proGroups([]), []);
});

test('claims a saving only when there is one', () => {
  assert.equal(savingBadge(50), 'Save 50%');
  assert.equal(savingBadge(null), '');
  assert.equal(planNote(true, '$5.00'), 'About $5.00 a month, billed yearly');
  assert.equal(planNote(true, null), 'Cancel anytime');
  assert.equal(planNote(false, '$5.00'), 'Cancel anytime');
});

test('stays in step with the shared paywall copy and mentions no trial', () => {
  assert.equal(PRO_PAGE_COPY.heroTitle, PAYWALL_HERO_TITLE);
  assert.equal(PRO_PAGE_COPY.heroSub, PAYWALL_HERO_SUB);
  assert.doesNotMatch(JSON.stringify(PRO_PAGE_COPY), /trial|—/i);
});

test('starts the more-with-Pro rows open while the list is short and folded when it is long', () => {
  const row = (key: string) => ({ key, label: key, free: 'A', pro: 'B' });
  const more = (n: number) => proGroups(Array.from({ length: n }, (_, i) => row(`x${i}`))).find((g) => g.key === 'more');
  assert.equal(moreRowsStartOpen(more(3)), true);
  assert.equal(moreRowsStartOpen(more(4)), false);
  assert.equal(moreRowsStartOpen(undefined), false);
});
