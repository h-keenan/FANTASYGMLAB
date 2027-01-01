import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ROOKIE_BOARD_PENDING_ACTION, rookieBoardPendingNote } from './adpPresentation.ts';

test('before the NFL draft the rookie board says the new class is not in yet and points to College Prospects', () => {
  const note = rookieBoardPendingNote(2027);
  assert.match(note, /^The 2027 rookie class is not in yet\./);
  assert.match(note, /College Prospects/);
  assert.equal(ROOKIE_BOARD_PENDING_ACTION, 'See College Prospects');
  assert.match(rookieBoardPendingNote(null), /^The new rookie class is not in yet\./);
});
