import assert from 'node:assert/strict';
import { test } from 'node:test';

import { prospectFollowFailedMessage } from './collegeScoutingCopy.ts';

test('a follow that was put back says why', () => {
  assert.equal(prospectFollowFailedMessage('premium_required', false), 'Following prospects is part of Pro.');
  assert.equal(prospectFollowFailedMessage('not_available', false), 'Could not follow this prospect. Try again.');
  assert.equal(prospectFollowFailedMessage(undefined, true), 'Could not unfollow this prospect. Try again.');
});
