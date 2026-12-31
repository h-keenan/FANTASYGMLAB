import assert from 'node:assert/strict';
import test from 'node:test';

import {
  lessonFinishAction,
  FRIEND_UNAVAILABLE,
  previewAnswer,
  ageCheckBody,
  birthdayError,
  isFriendCreateUrl,
  friendNormalizeCode,
  friendReasonMessage,
  friendsUnavailable,
  joinCodeFromUrl,
  previewLine,
  previewTitle,
  MODE_JOIN,
  MODE_LEAGUE,
  MODE_PRACTICE,
  NO_MONEY_NOTE,
  PRACTICE_NOTE_BODY,
  PRACTICE_NOTE_TITLE,
  FRIEND_CREATE_APP_URL,
} from './friendLeagues.ts';

test('every server reason has a plain sentence and no em dash', () => {
  const reasons = [
    'friend_leagues_unavailable', 'name_not_allowed', 'age_check_required', 'age_blocked', 'premium_required', 'lobby_limit_reached',
    'league_not_found', 'not_member', 'already_joined', 'removed_from_league', 'league_full', 'team_name_taken', 'host_cannot_leave',
    'not_commissioner', 'seat_empty', 'cannot_remove_self', 'cannot_target_self', 'practice_in_progress', 'rate_limited', 'game_limit_reached', 'sim_busy',
  ];
  for (const r of reasons) {
    const text = friendReasonMessage(r, 'name');
    assert.ok(text.length > 10, r);
    assert.ok(!text.includes('—'), r);
    assert.notEqual(text, friendReasonMessage('totally_unknown'), r);
  }
  assert.match(friendReasonMessage('name_not_allowed', 'team_name'), /team name/);
  assert.match(friendReasonMessage('name_not_allowed', 'name'), /league name/);
});

test('unavailable means the feature stays hidden', () => {
  assert.equal(friendsUnavailable({ reason: FRIEND_UNAVAILABLE }), true);
  assert.equal(friendsUnavailable(null), true);
  assert.equal(friendsUnavailable({ reason: '' }), false);
});

test('birthday check accepts a month and year, sends only numbers for both', () => {
  const now = new Date(Date.UTC(2026, 11, 28));
  assert.equal(birthdayError('5', '2001', now), null);
  assert.ok(birthdayError('13', '2001', now));
  assert.ok(birthdayError('0', '2001', now));
  assert.ok(birthdayError('5', '01', now));
  assert.ok(birthdayError('5', '2027', now));
  assert.ok(birthdayError('', '', now));
  assert.deepEqual(ageCheckBody('05', '2001'), { birth_month: 5, birth_year: 2001 });
  assert.deepEqual(Object.keys(ageCheckBody('5', '2001')).sort(), ['birth_month', 'birth_year']);
});

test('codes and links', () => {
  assert.equal(friendNormalizeCode(' k7m-2qx9 '), 'K7M2QX');
  assert.equal(joinCodeFromUrl('https://fantasydesk.app/join/k7m2qx'), 'K7M2QX');
  assert.equal(joinCodeFromUrl('fantasygmlab://join/K7M2QX?x=1'), 'K7M2QX');
  assert.equal(joinCodeFromUrl('fantasygmlab://gm-game?quickstart=1'), null);
  assert.equal(joinCodeFromUrl('https://fantasydesk.app/join/TOOLONGCODE'), null);
  assert.equal(joinCodeFromUrl(null), null);
});

test('the old create link is recognised and nothing else is', () => {
  assert.equal(isFriendCreateUrl('fantasygmlab://friends/new'), true);
  assert.equal(isFriendCreateUrl('fantasygmlab://friends/new/'), true);
  assert.equal(isFriendCreateUrl('fantasygmlab://friends/K7M2QX'), false);
  assert.equal(isFriendCreateUrl('fantasygmlab://gm-game?quickstart=1'), false);
  assert.equal(isFriendCreateUrl(null), false);
});

test('the friend preview lines', () => {
  assert.equal(previewLine({ host_first_name: 'Alex', seats_filled: 3, seats_total: 8 }), 'Alex and 2 friends are in. 5 spots left. You see the others after you join.');
  assert.match(previewLine({ host_first_name: '', seats_filled: 1, seats_total: 8 }), /^The commissioner is in\. 7 spots left/);
  assert.equal(previewTitle({ host_first_name: 'Alex', league_name: 'Sunday Regulars' }), 'Alex invited you to Sunday Regulars');
});

test('finishing a lesson goes back to the home under it, else puts a home in its place', () => {
  const home = { name: 'FriendLeagueHome', params: { code: 'ab12cd' } };
  assert.equal(lessonFinishAction([home, { name: 'Lesson' }], 'AB12CD'), 'back');
  assert.equal(lessonFinishAction([{ name: 'Home' }, home, { name: 'Lesson' }], 'ab12cd'), 'back');
  assert.equal(lessonFinishAction([{ name: 'Home' }, { name: 'Lesson' }], 'ab12cd'), 'replace');
  assert.equal(lessonFinishAction([{ name: 'FriendLeagueHome', params: { code: 'zzzzzz' } }, { name: 'Lesson' }], 'ab12cd'), 'replace');
  // The lesson itself (last route) never counts as the home.
  assert.equal(lessonFinishAction([{ name: 'FriendLeagueHome', params: { code: 'ab12cd' } }], 'ab12cd'), 'replace');
});

test('an invite link on a server without friends leagues is an ordinary lobby, never "could not reach the server"', () => {
  assert.equal(previewAnswer(404, { detail: 'Not Found' }).reason, FRIEND_UNAVAILABLE);
  assert.equal(previewAnswer(404, null).reason, FRIEND_UNAVAILABLE);
  assert.equal(previewAnswer(200, { ok: false, reason: 'league_not_found' }).reason, 'league_not_found');
  assert.equal(previewAnswer(200, { ok: true, reason: '', league_name: 'Sunday' }).league_name, 'Sunday');
  assert.equal(previewAnswer(503, { ok: false, error: 'busy' }).reason, 'network');
  assert.equal(previewAnswer(502, null).reason, 'network');
});

test('the how to play step tells the truth about what is live now', () => {
  const words = [MODE_LEAGUE.title, MODE_LEAGUE.body, MODE_LEAGUE.cta, MODE_JOIN.title, MODE_JOIN.body, MODE_PRACTICE.title, MODE_PRACTICE.body, PRACTICE_NOTE_TITLE, PRACTICE_NOTE_BODY, NO_MONEY_NOTE].join(' ');
  // One shared league, real NFL players, made up Sim scores. Never the old "own copy" or a real games promise.
  assert.match(PRACTICE_NOTE_BODY, /real NFL players/);
  assert.match(PRACTICE_NOTE_BODY, /Sim, not from real games/);
  assert.match(PRACTICE_NOTE_BODY, /same one/);
  assert.doesNotMatch(words, /own copy|2027|real games start|\bhost\b|Retry|[\u2013\u2014]|\bchat\b/i);
  assert.match(MODE_LEAGUE.body, /commissioner/);
});

test('the old create link still opens the real create screen (the app routes it to SimLobbyCreate)', () => {
  assert.equal(isFriendCreateUrl(FRIEND_CREATE_APP_URL), true);
});
