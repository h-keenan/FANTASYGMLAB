import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LOBBY_TABS,
  lobbyCodeReady,
  lobbyCreateBlock,
  lobbyJoinLink,
  lobbyMembersShown,
  lobbyNormalizeCode,
  lobbyReasonMessage,
  lobbySeatsLine,
  lobbyShareMessage,
  lobbyTabHours,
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
