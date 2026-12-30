import assert from 'node:assert/strict';
import { test } from 'node:test';

import { notReadyReasonMessage } from './notReadyMessages.ts';
import { matchupReasonMessage, myTeamReasonMessage, notReadyAction, todayReasonMessage, waiversReasonMessage } from './notReadyPages.ts';

test('the three link reasons share one sentence per page, and the pages use their own words', () => {
  for (const reason of ['no_sleeper_username_linked', 'sleeper_user_not_found', 'not_a_member_of_league']) {
    assert.equal(myTeamReasonMessage(reason), myTeamReasonMessage('no_sleeper_username_linked'));
    assert.match(String(waiversReasonMessage(reason)), /waivers/);
    assert.match(String(matchupReasonMessage(reason)), /matchup/);
    assert.match(String(todayReasonMessage(reason)), /today/);
  }
});

test('empty roster and no player data are classified once', () => {
  assert.match(String(myTeamReasonMessage('empty_roster')), /empty/);
  assert.equal(notReadyReasonMessage('empty_roster', { linkAccount: 'x' }), null);
  assert.match(String(waiversReasonMessage('no_player_data')), /Player data/);
  assert.equal(myTeamReasonMessage('something_new'), null);
});

test('a missing link sends the person to Account; anything else is Check again', () => {
  assert.deepEqual(notReadyAction('no_sleeper_username_linked'), { kind: 'account', label: 'Open Account' });
  assert.deepEqual(notReadyAction('empty_roster'), { kind: 'retry', label: 'Check again' });
});

test('not-ready copy has no em-dashes', () => {
  for (const text of [myTeamReasonMessage('no_player_data'), todayReasonMessage('empty_roster'), matchupReasonMessage('no_sleeper_username_linked')]) {
    assert.ok(!String(text).includes('—'));
  }
});
