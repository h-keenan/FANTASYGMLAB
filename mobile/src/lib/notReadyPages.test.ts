import assert from 'node:assert/strict';
import { test } from 'node:test';

import { notReadyReasonMessage } from './notReadyMessages.ts';
import { NOT_READY_MESSAGES, matchupReasonMessage, myTeamReasonMessage, notReadyAction, todayReasonMessage, tradeAnalyzerReasonMessage, tradeHubReasonMessage, waiversReasonMessage } from './notReadyPages.ts';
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

test('a failed league read is said as a read to try again, never as an empty roster', () => {
  for (const platform of ['', 'ESPN', 'Yahoo']) {
    for (const message of [myTeamReasonMessage('league_not_found', platform), todayReasonMessage('league_not_found', platform), matchupReasonMessage('league_not_found', platform)]) {
      assert.match(String(message), /couldn't read this .*league just now\. Try again\./);
      assert.ok(!/empty/.test(String(message)));
    }
  }
  assert.match(String(myTeamReasonMessage('league_not_found', 'Yahoo')), /this Yahoo league/);
  assert.deepEqual(notReadyAction('league_not_found'), { kind: 'retry', label: 'Try again' });
});

test('an imported league that lost your team says so in its own platform words and points at Home, not Sleeper or Account', () => {
  for (const reason of ['not_a_member_of_league', 'espn_team_not_selected']) {
    for (const message of [myTeamReasonMessage(reason, 'MFL'), todayReasonMessage(reason, 'MFL'), matchupReasonMessage(reason, 'MFL'), tradeAnalyzerReasonMessage(reason, 'MFL')]) {
      assert.match(String(message), /this MFL league/);
      assert.ok(!/Sleeper/.test(String(message)));
    }
    assert.deepEqual(notReadyAction(reason, 'MFL'), { kind: 'home', label: 'Open Home' });
  }
  // Sleeper leagues keep their sentence and the Account button.
  assert.match(String(myTeamReasonMessage('not_a_member_of_league')), /Link your Sleeper account/);
  assert.deepEqual(notReadyAction('not_a_member_of_league'), { kind: 'account', label: 'Open Account' });
});

test('a league Sleeper says is gone has its own sentence and is never told to link an account', () => {
  const sentence = 'Sleeper says this league no longer exists.';
  assert.equal(notReadyReasonMessage('league_deleted', { linkAccount: 'x' }), sentence);
  for (const message of [myTeamReasonMessage('league_deleted'), waiversReasonMessage('league_deleted'), tradeHubReasonMessage('league_deleted'), todayReasonMessage('league_deleted'), tradeAnalyzerReasonMessage('league_deleted'), matchupReasonMessage('league_deleted')]) {
    assert.equal(message, sentence);
  }
});

test('an empty roster in a live or finished league never says the draft is in progress', () => {
  for (const status of [undefined, null, '', 'pre_draft', 'drafting']) assert.match(String(todayReasonMessage('empty_roster', '', status)), /draft is still in progress/);
  for (const status of ['in_season', 'complete']) {
    const text = String(todayReasonMessage('empty_roster', '', status));
    assert.match(text, /no players/);
    assert.ok(!/draft|\u2014/.test(text));
  }
});
