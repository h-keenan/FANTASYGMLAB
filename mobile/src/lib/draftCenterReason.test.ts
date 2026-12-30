// Run with: node --experimental-strip-types --test src/lib/draftCenterReason.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { draftCenterNotReady } from './draftCenterReason.ts';

test('a reason on an unlocked answer is not ready', () => {
  assert.equal(draftCenterNotReady({ reason: 'no_rankings_data' }), true);
  assert.equal(draftCenterNotReady({ reason: 'no_player_data', is_premium: true }), true);
});

test('a normal board and the Pro lock are not a not-ready note', () => {
  assert.equal(draftCenterNotReady({ reason: '' }), false);
  assert.equal(draftCenterNotReady({}), false);
  assert.equal(draftCenterNotReady({ reason: 'premium_required', is_premium: false }), false);
});
