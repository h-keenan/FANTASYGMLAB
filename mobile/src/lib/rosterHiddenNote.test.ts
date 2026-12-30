import assert from 'node:assert/strict';
import { test } from 'node:test';

import { rosterHiddenNote } from './rosterHiddenNote.ts';

test('says how many players were left out, and nothing when none were', () => {
  assert.equal(rosterHiddenNote(0), null);
  assert.equal(rosterHiddenNote(1), '1 player is not shown because we have no details for him yet.');
  assert.equal(rosterHiddenNote(3), '3 players are not shown because we have no details for them yet.');
});
