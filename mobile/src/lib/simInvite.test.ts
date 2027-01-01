import assert from 'node:assert/strict';
import test from 'node:test';

import { inviteFacts, invitePreviewAnswer, inviteSeats, inviteStateCopy, inviteTeamName, inviteView, INVITE_FEATURES, type SimInvite } from './simInvite.ts';

const invite: SimInvite = {
  status: 'open', league_name: 'Sunday Crew', host_team: 'Harbor Foxes', teams: 12, seats_filled: 2,
  seats: [{ team_name: 'Harbor Foxes' }, { team_name: null }], starts_text: 'Starts when the commissioner starts it',
  week_hours: 24, week_text: 'A new week every day', season_text: 'Full season with playoffs',
};

test('every answer maps to one screen', () => {
  assert.equal(inviteView({ ok: true, reason: '', invite }), 'open');
  assert.equal(inviteView({ ok: false, reason: 'lobby_not_found', invite: { status: 'not_found' } }), 'gone');
  assert.equal(inviteView(invitePreviewAnswer(429, null)), 'busy');
  assert.equal(inviteView(invitePreviewAnswer(404, null)), 'unavailable');
  assert.equal(inviteView(invitePreviewAnswer(500, null)), 'offline');
});

test('seats draw in full for every league size and facts are plain words', () => {
  for (const teams of [8, 10, 12, 14]) assert.equal(inviteSeats({ ...invite, teams }).length, teams);
  assert.equal(inviteSeats(invite)[1].label, 'Hidden name');
  assert.deepEqual(inviteFacts(invite).map((f) => `${f.strong ?? ''} ${f.text}`.trim()), ['2 of 12 seats taken', 'Starts when the commissioner starts it', 'Full season with playoffs, a new week every day']);
});

test('copy has no em-dash, no emoji and says Try again', () => {
  const all = [...INVITE_FEATURES.flatMap((f) => [f.title, f.body]), ...(['full', 'started', 'gone', 'busy', 'unavailable', 'offline'] as const).flatMap((v) => Object.values(inviteStateCopy(v, invite)))];
  for (const t of all) assert.doesNotMatch(t, /—|\p{Extended_Pictographic}|Retry/u);
  assert.equal(inviteTeamName('maple'), "maple's Team");
  assert.equal(inviteTeamName(''), '');
});

test('the started card never says the draft is under way, and points at a team the commissioner opens', () => {
  const c = inviteStateCopy('started', invite);
  assert.doesNotMatch(c.body, /under way|draft/i);
  assert.match(c.body, /commissioner opens/);
});

test('a started league with a team the commissioner opened offers the join, and the rules show as lines', () => {
  const started: SimInvite = { ...invite, status: 'started', seats_open: 1, rules: ['Scoring: PPR', 'Automatic, the computer drafts'] };
  assert.equal(inviteView({ ok: true, reason: '', invite: started }), 'open');
  assert.equal(inviteView({ ok: true, reason: '', invite: { ...started, seats_open: 0 } }), 'started');
  assert.deepEqual(inviteFacts(started).slice(3).map((f) => f.text), ['Scoring: PPR', 'Automatic, the computer drafts']);
});
