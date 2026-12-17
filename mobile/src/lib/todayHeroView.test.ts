import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { TODAY_COPY, todayGainText, todayPriorityFromSwap, todayRoomTone } from './todayHeroView.ts';

const player = (id: string, name: string) => ({ id, name, position: 'WR', team: 'TM', tier: null });

describe('todayHeroView', () => {
  it('names both players as J. Surname and leads with the one coming in', () => {
    const view = todayPriorityFromSwap({ out: player('1', 'Terry Runner'), replacement: player('2', 'Aaron Receiver'), gain: 3.24 });
    assert.equal(view?.title, 'Start A. Receiver over T. Runner');
    assert.equal(view?.gainText, '+3.2');
    assert.equal(view?.gainLabel, TODAY_COPY.pointsThisWeek);
    assert.deepEqual(view?.players.map((p) => p.id), ['2', '1']);
  });
  it('handles an empty slot and a missing replacement', () => {
    assert.equal(todayPriorityFromSwap({ out: null, replacement: player('2', 'Aaron Receiver'), gain: null })?.title, 'Fill an empty slot with A. Receiver');
    assert.equal(todayPriorityFromSwap({ out: player('1', 'Terry Runner'), replacement: null, gain: 2 }), null);
    assert.equal(todayPriorityFromSwap(null), null);
  });
  it('only shows a positive gain', () => {
    assert.equal(todayGainText(0), null);
    assert.equal(todayGainText(-1), null);
    assert.equal(todayGainText(null), null);
    assert.equal(todayGainText(11.25), '+11.3');
  });
  it('never returns red and never uses an em-dash', () => {
    assert.equal(todayRoomTone('danger'), 'warning');
    assert.equal(todayRoomTone('success'), 'success');
    for (const text of Object.values(TODAY_COPY)) assert.equal(text.includes('—'), false);
  });
});
