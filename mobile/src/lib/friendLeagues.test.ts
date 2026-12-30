import assert from 'node:assert/strict';
import test from 'node:test';

import {
  lessonFinishAction,
  FRIEND_INVITE_SIZES,
  FRIEND_UNAVAILABLE,
  previewAnswer,
  ageCheckBody,
  birthdayError,
  draftCountdown,
  friendJoinLink,
  friendJoinLinkDisplay,
  isFriendCreateUrl,
  leagueRowLine,
  myLeaguesFrom,
  optionsReady,
  friendNormalizeCode,
  friendReasonMessage,
  friendShareMessage,
  friendsUnavailable,
  isUpsellReason,
  joinCodeFromUrl,
  memberSubtitle,
  nameBlock,
  previewLine,
  previewTitle,
  sizeNote,
  teamsForFriends,
  whoJoinedLine,
  type FriendMember,
} from './friendLeagues.ts';

const member = (over: Partial<FriendMember>): FriendMember => ({ seat: 1, is_you: false, is_commissioner: false, blocked: false, team_name: 'Maya', practice_done: false, ...over });

test('sizes 7, 9, 11, 13 friends make 8, 10, 12, 14 teams (the values the server accepts)', () => {
  assert.deepEqual(FRIEND_INVITE_SIZES.map(teamsForFriends), [8, 10, 12, 14]);
  assert.match(sizeNote(7), /an 8 team league with you/);
  assert.match(sizeNote(9), /a 10 team league with you/);
});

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

test('upsell reasons are exactly the two the server refuses a creator with', () => {
  assert.equal(isUpsellReason('premium_required'), true);
  assert.equal(isUpsellReason('lobby_limit_reached'), true);
  assert.equal(isUpsellReason('league_full'), false);
});

test('unavailable means the feature stays hidden', () => {
  assert.equal(friendsUnavailable({ reason: FRIEND_UNAVAILABLE }), true);
  assert.equal(friendsUnavailable(null), true);
  assert.equal(friendsUnavailable({ reason: '' }), false);
});

test('countdown: December 2026 is 8 months to the August 2027 draft', () => {
  const c = draftCountdown(new Date(Date.UTC(2026, 11, 28)));
  assert.equal(c.value, '8');
  assert.equal(c.unit, 'months');
  assert.equal(c.title, 'Draft day is in August');
  assert.ok(c.progress > 0 && c.progress < 0.2);
});

test('countdown: counts days in the last month, then says so during and after August', () => {
  assert.deepEqual([draftCountdown(new Date(Date.UTC(2027, 6, 20))).value, draftCountdown(new Date(Date.UTC(2027, 6, 20))).unit], ['12', 'days']);
  assert.equal(draftCountdown(new Date(Date.UTC(2027, 7, 15))).value, 'Aug');
  assert.equal(draftCountdown(new Date(Date.UTC(2027, 8, 2))).value, 'Now');
  assert.equal(draftCountdown(new Date(Date.UTC(2027, 8, 2))).progress, 1);
  assert.equal(draftCountdown(new Date(Date.UTC(2026, 5, 1))).progress, 0);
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
  assert.equal(friendJoinLink('K7M2QX'), 'https://fantasydesk.app/join/K7M2QX');
  assert.equal(friendJoinLinkDisplay('K7M2QX'), 'fantasydesk.app/join/K7M2QX');
  assert.match(friendShareMessage({ name: 'Sunday Regulars', code: 'K7M2QX' }), /Sunday Regulars.*K7M2QX.*fantasydesk\.app\/join\/K7M2QX/);
  assert.equal(joinCodeFromUrl('https://fantasydesk.app/join/k7m2qx'), 'K7M2QX');
  assert.equal(joinCodeFromUrl('fantasygmlab://join/K7M2QX?x=1'), 'K7M2QX');
  assert.equal(joinCodeFromUrl('fantasygmlab://gm-game?quickstart=1'), null);
  assert.equal(joinCodeFromUrl('https://fantasydesk.app/join/TOOLONGCODE'), null);
  assert.equal(joinCodeFromUrl(null), null);
});

test('the create deep link is recognised and nothing else is', () => {
  assert.equal(isFriendCreateUrl('fantasygmlab://friends/new'), true);
  assert.equal(isFriendCreateUrl('fantasygmlab://friends/new/'), true);
  assert.equal(isFriendCreateUrl('fantasygmlab://friends/K7M2QX'), false);
  assert.equal(isFriendCreateUrl('fantasygmlab://gm-game?quickstart=1'), false);
  assert.equal(isFriendCreateUrl(null), false);
});

test('league name check', () => {
  assert.ok(nameBlock('  '));
  assert.ok(nameBlock('x'.repeat(31)));
  assert.equal(nameBlock('Sunday Regulars'), null);
});

test('lines for who joined, member rows and the friend preview', () => {
  const members = [member({ is_you: true, is_commissioner: true, team_name: 'Alex' }), member({ seat: 2, team_name: 'Maya' }), member({ seat: 3, team_name: 'Dan', practice_done: true })];
  assert.equal(whoJoinedLine({ seats_filled: 3, teams: 8, members }), '3 of 8 spots filled. Maya and Dan have joined.');
  assert.match(whoJoinedLine({ seats_filled: 1, teams: 8, members: members.slice(0, 1) }), /Nobody else/);
  assert.equal(memberSubtitle(members[0]), 'You, commissioner');
  assert.equal(memberSubtitle(members[1]), 'In the league');
  assert.equal(memberSubtitle(members[2]), 'Finished the practice draft');
  assert.equal(memberSubtitle(member({ blocked: true })), 'You blocked this person');
  assert.equal(previewLine({ host_first_name: 'Alex', seats_filled: 3, seats_total: 8 }), 'Alex and 2 friends are in. 5 spots left. You see the others after you join.');
  assert.match(previewLine({ host_first_name: '', seats_filled: 1, seats_total: 8 }), /^The commissioner is in\. 7 spots left/);
  assert.equal(previewTitle({ host_first_name: 'Alex', league_name: 'Sunday Regulars' }), 'Alex invited you to Sunday Regulars');
});

test('league list row line', () => {
  assert.equal(leagueRowLine({ seats_filled: 3, teams: 8, is_commissioner: true }), 'Commissioner, 3 of 8 teams');
  assert.equal(leagueRowLine({ seats_filled: 3, teams: 8, is_commissioner: false }), '3 of 8 teams');
});

test('the unavailable path: production answers friend_leagues_unavailable and nothing new is shown', () => {
  const off = { ok: false, reason: FRIEND_UNAVAILABLE };
  assert.equal(optionsReady(off as never), false);
  assert.equal(optionsReady(null), false);
  assert.equal(optionsReady({ ok: false, reason: 'rate_limited' } as never), false);
  assert.equal(optionsReady({ ok: true, reason: '' } as never), true);
  assert.deepEqual(myLeaguesFrom(off), []);
  assert.deepEqual(myLeaguesFrom(null), []);
  assert.deepEqual(myLeaguesFrom({ ok: true, reason: '', leagues: [{ code: 'K7M2QX' } as never] }).length, 1);
  assert.deepEqual(myLeaguesFrom({ ok: true, reason: '' }), []);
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
