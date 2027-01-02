import assert from 'node:assert/strict';
import { test } from 'node:test';

import { leadHeadline, scoreCardSizes, scoreCardView, scoreLeader, scoreText, winBarPercent } from './scoreCard.ts';
import { marksOnScreen, versusLead } from './versusRow.ts';

const base = { week: 'Week 6', status: 'Plays 8:00 PM', mineScore: 94.8, theirsScore: 97.2, winPercent: 46, basis: 'projected' as const, mineName: 'You', theirsName: 'Checkdown Champs' };

test('the leader is decided at one decimal; equal scores are even; a missing score has no leader', () => {
  assert.equal(scoreLeader(94.8, 97.2), 'theirs');
  assert.equal(scoreLeader(97.24, 97.2), 'even');
  assert.equal(scoreLeader(98, 97.2), 'mine');
  assert.equal(scoreLeader(null, 97.2), null);
});

test('a missing score stays missing and a win chance is 1 to 99 until the game is decided', () => {
  assert.equal(scoreText(null), null);
  assert.equal(scoreText(94.84), '94.8');
  assert.equal(winBarPercent(100), 99);
  assert.equal(winBarPercent(0), 1);
  assert.equal(winBarPercent(100, true), 100);
  assert.equal(winBarPercent(null), null);
});

test('builds the card: week, status, both scores, the win line and what the scores are', () => {
  const view = scoreCardView(base);
  assert.equal(view.mine, '94.8');
  assert.equal(view.leader, 'theirs');
  assert.equal(view.winText, '46% to win');
  assert.equal(view.basisLabel, 'Projected');
  assert.equal(scoreCardView({ ...base, basis: 'live' }).basisLabel, 'Live');
  const none = scoreCardView({ ...base, winPercent: null, mineScore: null, theirsScore: null });
  assert.equal(none.winText, null);
  assert.equal(none.basisLabel, null);
});

test('sizes: 34 scores and 48 crests, 28 and 44 under 390, 24 and 40 under 340', () => {
  assert.deepEqual(scoreCardSizes(390), { crest: 48, score: 34 });
  assert.deepEqual(scoreCardSizes(360), { crest: 44, score: 28 });
  assert.deepEqual(scoreCardSizes(320), { crest: 40, score: 24 });
});

test('the headline says who leads by how much', () => {
  assert.equal(leadHeadline(124.8, 116.2), 'You lead by 8.6');
  assert.equal(leadHeadline(90, 100), 'You trail by 10.0');
  assert.equal(leadHeadline(90, 90), 'Even');
  assert.equal(leadHeadline(null, 90), null);
});

test('versus rows: the higher side wins; the legend lists only marks on screen', () => {
  assert.equal(versusLead('mine', 'mine'), 'win');
  assert.equal(versusLead('mine', 'opponent'), 'lose');
  assert.equal(versusLead('tie', 'mine'), 'even');
  assert.deepEqual(marksOnScreen(['final', null, 'live', 'final']), ['live', 'final']);
});
