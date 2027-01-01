import assert from 'node:assert/strict';
import test from 'node:test';

import {
  lobbySeatsLegend,
  lobbyActionAnswer,
  LOBBY_TABS,
  lobbyCodeReady,
  lobbyCreateBlock,
  lobbyCreateCard,
  lobbyGoneCopy,
  lobbyJoinLink,
  lobbyMembersShown,
  lobbyNormalizeCode,
  lobbyReasonMessage,
  lobbySeatsLine,
  lobbyShareMessage,
  lobbyStatusChip,
  lobbyStatusNote,
  lobbyTabHours,
  showLobbyTabs,
  lobbyWeekNote,
  type SimLobbyMember,
} from './simLobby.ts';

const member = (i: number): SimLobbyMember => ({ team_name: `Team ${i}`, is_host: i === 0, is_you: i === 0 });

test('week note and tabs', () => {
  assert.equal(lobbyWeekNote(48, 34), '48h: a 17 week season runs about 34 days.');
  assert.deepEqual(LOBBY_TABS.map((t) => lobbyTabHours(t.key)), [0, 24, 48, 72]);
});

test('seats, code and link', () => {
  assert.equal(lobbySeatsLine({ seats_open: 9, teams: 12 }), '9 spots left of 12');
  assert.equal(lobbySeatsLine({ seats_open: 0, teams: 8 }), 'Full, 8 of 8 seats taken');
  assert.equal(lobbyNormalizeCode(' k7q-x2m9 '), 'K7QX2M');
  assert.equal(lobbyCodeReady('k7qx2'), false);
  assert.equal(lobbyJoinLink('K7QX2M'), 'https://fantasydesk.app/join/K7QX2M');
  assert.match(lobbyShareMessage({ name: 'Sunday Scaries', code: 'K7QX2M' }), /Code K7QX2M: https:\/\/fantasydesk\.app\/join\/K7QX2M/);
});

test('long member lists fold, short ones do not', () => {
  const many = Array.from({ length: 12 }, (_, i) => member(i));
  assert.equal(lobbyMembersShown(many, false).hidden, 6);
  assert.equal(lobbyMembersShown(many, true).hidden, 0);
  assert.equal(lobbyMembersShown(many.slice(0, 4), false).hidden, 0);
});

test('create block and reasons carry no em-dash or emoji', () => {
  assert.notEqual(lobbyCreateBlock('  '), null);
  assert.equal(lobbyCreateBlock('Sunday Scaries'), null);
  for (const r of ['lobby_not_found', 'lobby_full', 'already_joined', 'host_cannot_leave', 'not_host', 'lobby_limit_reached', 'premium_required', 'sim_storage_unavailable', 'x']) {
    assert.doesNotMatch(lobbyReasonMessage(r), /—|…|\p{Extended_Pictographic}/u);
  }
});

test('waiting vs started copy and the start reasons', () => {
  const base = { started: false, ai_seats: 10, is_host: true, can_start: true };
  assert.equal(lobbyStatusChip({ started: false }), 'Waiting');
  assert.equal(lobbyStatusChip({ started: true }), 'Started');
  assert.equal(lobbyStatusNote(base), 'Starting locks the lobby. 10 AI GMs fill the empty seats.');
  assert.match(lobbyStatusNote({ ...base, can_start: false }), /needs 2 teams/);
  assert.match(lobbyStatusNote({ ...base, is_host: false }), /Waiting for the commissioner/);
  assert.equal(lobbyStatusNote({ ...base, started: true, ai_seats: 1 }), 'League started. 1 AI GM holds the empty seat.');
  assert.equal(lobbySeatsLine({ seats_open: 4, teams: 8, started: true }), 'Started, 8 teams');
  for (const r of ['not_enough_members', 'lobby_started', 'lobby_not_started', 'not_member', 'game_limit_reached', 'sim_busy']) {
    assert.notEqual(lobbyReasonMessage(r), lobbyReasonMessage('nope'));
    assert.doesNotMatch(lobbyReasonMessage(r), /—|…/u);
  }
});

test('the create card tells the truth for Free with a free season, Free without, and Pro', () => {
  const free = lobbyCreateCard({ is_premium: false, free_season_used: false, can_create: true });
  assert.equal(free.needsPro, false);
  assert.doesNotMatch(free.title, /needs Pro/);
  assert.equal(free.line, 'Free season: unused');
  const spent = lobbyCreateCard({ is_premium: false, free_season_used: true, can_create: false });
  assert.equal(spent.needsPro, true);
  assert.match(spent.title, /needs Pro/);
  const pro = lobbyCreateCard({ is_premium: true, free_season_used: true, can_create: true });
  assert.equal(pro.needsPro, false);
  assert.equal(pro.line, null);
  for (const c of [free, spent, pro]) assert.doesNotMatch(`${c.title} ${c.note}`, /—|…/u);
});

test('a deleted league says it was deleted, a bad code says it does not match', () => {
  assert.equal(lobbyGoneCopy('deleted').title, 'This league was deleted');
  assert.match(lobbyGoneCopy('deleted').subtitle, /commissioner deleted/);
  assert.equal(lobbyGoneCopy('never_found').title, 'League not found');
  assert.equal(lobbyGoneCopy('never_found').subtitle, lobbyReasonMessage('lobby_not_found'));
});

test('already joined with no lobby reads the lobby once; any other answer is left alone', async () => {
  const lobby = { code: 'K7QX2M' } as never;
  const read = async () => ({ ok: true, reason: '', lobby });
  assert.equal((await lobbyActionAnswer({ ok: false, reason: 'already_joined' }, read)).lobby, lobby);
  const joined = { ok: true, reason: '', lobby: { code: 'OTHER1' } as never };
  assert.equal(await lobbyActionAnswer(joined, read), joined);
  const full = { ok: false, reason: 'lobby_full' };
  assert.equal(await lobbyActionAnswer(full, read), full);
});

test('the seat legend says how many people and how many AI hold the seats', () => {
  assert.equal(lobbySeatsLegend({ seats_filled: 3, ai_seats: 9 }), '3 people, 9 AI');
  assert.equal(lobbySeatsLegend({ seats_filled: 1, ai_seats: 11 }), '1 person, 11 AI');
  assert.equal(lobbySeatsLegend({ seats_filled: 12, ai_seats: 0 }), '12 people, 0 AI');
});

test('hides the week-length row only when the whole public list is empty', () => {
  assert.equal(showLobbyTabs('all', []), false);
  assert.equal(showLobbyTabs('all', null), false);
  assert.equal(showLobbyTabs('all', [{}]), true);
  assert.equal(showLobbyTabs('48', []), true);
  assert.equal(showLobbyTabs('48', null), true);
});
