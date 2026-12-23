import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildDecisionQueue, type DecisionItem } from './decisionQueue.ts';
import { TODAY_COPY, nextLockLine, todayAlsoRows, todayAlsoSub, todayHandledSub, todayDoFirstView, todayGainText, todayPriorityFromSwap, todayRoomTone } from './todayHeroView.ts';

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

describe('do this first hero', () => {
  const wire: DecisionItem = {
    category: 'top_priority', headline: 'Add Qadir Ismail', reason: 'He is the direct backup to your injured starter, so he gets the work. It helps you now.', destination: 'waivers',
    route_player_id: 'q', route_player_name: 'Qadir Ismail', route_player_position: 'TE', route_player_team: 'CHI', route_player_tier: '', route_player_score: 60, mentioned_players: [], presentation: null,
  };
  const q = buildDecisionQueue({ now: new Date(2026, 11, 15, 12), moves: [], thisWeek: null, items: [wire], tradeWindow: null });
  it('leads with the waiver as a sentence, a green bid and the whole reason', () => {
    const v = todayDoFirstView(q.next!, 'Bid $0-$1');
    assert.equal(v.kicker, 'Do this first · Waivers');
    assert.equal(v.title, 'Claim Q. Ismail');
    assert.equal(v.subtitle, 'TE · CHI');
    assert.deepEqual(v.bid, { value: '$0-$1', label: 'suggested bid' });
    assert.equal(v.reason, wire.reason);
    assert.equal(v.reason?.includes('\u2026'), false);
  });
  it('lists the next ranked actions and formats the next lock', () => {
    assert.equal(todayAlsoRows(q.all, 3)[0].title, 'Claim Q. Ismail');
    assert.equal(nextLockLine(null), null);
    assert.match(nextLockLine(Date.parse('2026-12-20T18:00:00Z')) ?? '', /^Next lock: /);
  });
});

describe('today row sublines', () => {
  it('joins the kind tag and the reason, and the label and note, with a middle dot', () => {
    assert.equal(todayAlsoSub({ tag: 'Lineup', detail: '2 starters questionable' }), 'Lineup · 2 starters questionable');
    assert.equal(todayAlsoSub({ tag: 'Waivers', detail: null }), 'Waivers');
    assert.equal(todayHandledSub({ label: 'Lineup', note: '6 of 6 active' }), 'Lineup · 6 of 6 active');
    assert.equal(todayHandledSub({ label: 'Lineup' }), 'Lineup');
  });
});
