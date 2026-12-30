import assert from 'node:assert/strict';
import { test } from 'node:test';

import { notReadyReasonMessage } from './notReadyMessages.ts';
import { NOT_READY_MESSAGES, matchupReasonMessage, myTeamReasonMessage, notReadyAction, todayReasonMessage, tradeHubReasonMessage, waiversReasonMessage } from './notReadyPages.ts';
import { ALERTS_LINK_ACCOUNT, ALERTS_USER_NOT_FOUND, MATCHUP_LINK_ACCOUNT, MATCHUP_NOT_ON_TEAM, TRADE_HUB_EMPTY_ROSTER, TRADE_HUB_LINK_ACCOUNT } from './notReadyCopy.ts';

test('the three link reasons share one sentence per page, and the pages use their own words', () => {
  for (const reason of ['no_sleeper_username_linked', 'sleeper_user_not_found', 'not_a_member_of_league']) {
    assert.equal(myTeamReasonMessage(reason), myTeamReasonMessage('no_sleeper_username_linked'));
    assert.match(String(waiversReasonMessage(reason)), /waivers/);
    if (reason !== 'not_a_member_of_league') assert.match(String(matchupReasonMessage(reason)), /matchup/);
    assert.match(String(todayReasonMessage(reason)), /today/);
  }
});

test('matchup and trade hub say the same thing as the web', () => {
  assert.equal(matchupReasonMessage('not_a_member_of_league'), MATCHUP_NOT_ON_TEAM);
  assert.equal(matchupReasonMessage('no_sleeper_username_linked'), MATCHUP_LINK_ACCOUNT);
  assert.equal(tradeHubReasonMessage('no_sleeper_username_linked'), TRADE_HUB_LINK_ACCOUNT);
  assert.equal(tradeHubReasonMessage('empty_roster'), TRADE_HUB_EMPTY_ROSTER);
});

test('alerts never send a phone user to the web app', () => {
  assert.equal(NOT_READY_MESSAGES.no_sleeper_username_linked, ALERTS_LINK_ACCOUNT);
  assert.equal(NOT_READY_MESSAGES.sleeper_user_not_found, ALERTS_USER_NOT_FOUND);
  for (const text of Object.values(NOT_READY_MESSAGES)) assert.ok(!/web app/i.test(text));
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
