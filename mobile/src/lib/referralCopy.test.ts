import assert from 'node:assert/strict';
import { test } from 'node:test';

import { referralHasData } from './referralCopy.ts';

const full = {
  link: 'https://app.fantasygmlab.com/?ref=ABC',
  connected_count: 0,
  comp_months_granted: 0,
  max_comp_months: 3,
  referrals_per_comp_month: 5,
  progress_toward_next_month: 0,
  referrals_needed_for_next_month: 5,
};

test('a complete invite has data', () => {
  assert.equal(referralHasData(full), true);
});

test('a missing link or reward number hides the block (no "undefined" copy)', () => {
  assert.equal(referralHasData({}), false);
  assert.equal(referralHasData(null), false);
  assert.equal(referralHasData({ ...full, link: '' }), false);
  assert.equal(referralHasData({ ...full, max_comp_months: undefined }), false);
  assert.equal(referralHasData({ ...full, referrals_per_comp_month: Number.NaN }), false);
});
