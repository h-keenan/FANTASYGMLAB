import test from 'node:test';
import assert from 'node:assert/strict';

import { picksUnknown, scopePicks, showsScopeToggle } from './draftPicksView.ts';

const ok = { picksFailed: false, rosterFailed: false, myRosterId: '7' };

test('a failed picks read is unknown, never "you hold none"', () => {
  assert.equal(picksUnknown('mine', { ...ok, picksFailed: true }), true);
  assert.equal(picksUnknown('league', { ...ok, picksFailed: true }), true);
  assert.equal(picksUnknown('mine', ok), false);
});

test('a failed roster read makes My Picks unknown but leaves the league list readable', () => {
  const reads = { picksFailed: false, rosterFailed: true, myRosterId: '' };
  assert.equal(picksUnknown('mine', reads), true);
  assert.equal(picksUnknown('league', reads), false);
});

test('the scope toggle is not removed by a failed roster read', () => {
  assert.equal(showsScopeToggle({ picksFailed: false, rosterFailed: true, myRosterId: '' }), true);
  assert.equal(showsScopeToggle({ picksFailed: false, rosterFailed: false, myRosterId: '' }), false);
  assert.equal(showsScopeToggle(ok), true);
});

test('My Picks without a roster is empty, not the whole league labelled as yours', () => {
  const picks = [{ owner_roster_id: '7' }, { owner_roster_id: '8' }];
  assert.deepEqual(scopePicks(picks, 'mine', ''), []);
  assert.deepEqual(scopePicks(picks, 'mine', '7'), [{ owner_roster_id: '7' }]);
  assert.equal(scopePicks(picks, 'league', '7').length, 2);
});
