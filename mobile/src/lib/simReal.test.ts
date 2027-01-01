import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isRealCode, realEnvelope, realLobby, realLockLine, realPointsLine, realWeekLines, type RealBlock, type RealLobbyRaw } from './simReal.ts';

const block = { season: 2027, layout: { rules: [] }, status: 'filling', first_kickoff_at: null, can_start_until: null, min_age: 13 } as unknown as RealBlock;
const raw = { code: '0K7QX2MPQRS', name: 'Sunday', teams: 8, seats_filled: 1, seats_open: 7, real: block } as unknown as RealLobbyRaw;

describe('real league shapes', () => {
  it('maps a preview onto the lobby the screens read', () => {
    const lobby = realLobby(raw);
    assert.equal(lobby.is_member, false);
    assert.equal(lobby.week_hours, 0);
    assert.equal(lobby.week_label, 'NFL weeks');
    assert.equal(lobby.ai_seats, 7);
    assert.equal(realEnvelope({ ok: true, reason: '', real_league: raw }).lobby?.code, '0K7QX2MPQRS');
    assert.equal(isRealCode('0K7QX2MPQRS'), true);
    assert.equal(isRealCode('K7QX2M'), false);
  });
  it('words a locked player, a bye and provisional points', () => {
    assert.equal(realLockLine({ locked: false, bye: true }), 'Bye week');
    assert.match(realLockLine({ locked: true, kickoff_at: '2027-09-12T17:00:00Z' }) ?? '', /^Locked since kickoff/);
    assert.equal(realPointsLine({ points_state: 'provisional', points: 12.34 }), '12.3 points, provisional');
    assert.deepEqual(realWeekLines(undefined), []);
  });
});
