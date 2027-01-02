import assert from 'node:assert/strict';
import test from 'node:test';

import { simRookieTradeTabs } from './simRookieTrade.ts';

test('no tab for an older save or a closed trade window', () => {
  assert.equal(simRookieTradeTabs(undefined), null);
  assert.equal(simRookieTradeTabs({ open: false, offers: [] }), null);
});

test('Trade sits beside Draft and counts only the offers still open', () => {
  assert.deepEqual(simRookieTradeTabs({ open: true, offers: [] }), [{ key: 'draft', label: 'Draft' }, { key: 'trade', label: 'Trade' }]);
  const offers = [{ draft: { open: true } }, { draft: { open: false } }, { draft: null }];
  assert.equal(simRookieTradeTabs({ open: true, offers })?.[1].label, 'Trade 2');
});
