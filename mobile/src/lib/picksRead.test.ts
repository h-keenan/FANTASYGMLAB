import test from 'node:test';
import assert from 'node:assert/strict';

import { picksUnread, PICKS_READ_FAILED } from './picksRead.ts';

test('a failed read and a not-ready server count as unread', () => {
  assert.equal(picksUnread(PICKS_READ_FAILED), true);
  assert.equal(picksUnread('no_player_data'), true);
  assert.equal(picksUnread('no_rankings_data'), true);
});

test('a valid no-picks answer is an answer', () => {
  for (const reason of ['', undefined, null, 'espn_not_supported', 'manual_not_supported']) {
    assert.equal(picksUnread(reason), false);
  }
});
