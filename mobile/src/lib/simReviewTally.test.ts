// Run with: node --experimental-strip-types --test src/lib/simReviewTally.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildSimReviewSections, reviewAwardTally, reviewSectionParts } from './simReview.ts';

const player = { id: '1', name: 'Jalen Coker', pos: 'WR', team: 'CAR', headshot_id: '1' };
const tally = {
  weeks_counted: 3,
  weeks_total: 14,
  awards: [
    { key: 'player_of_week', total: 3, holders: [{ id: '1', team_id: 'a', team_name: 'Ghosts', player, count: 2, weeks: [1, 3], is_you: false }] },
    { key: 'best_manager', total: 3, holders: [{ id: 'b', team_id: 'b', team_name: 'Pirates', player: null, count: 2, weeks: [3, 4], is_you: true }] },
    { key: 'mystery', total: 1, holders: [{ id: 'x', team_name: 'X', count: 1, weeks: [1] }] },
  ],
};

test('the tally becomes one section with short names, counts and weeks', () => {
  const sec = reviewAwardTally(tally);
  assert.ok(sec && sec.kind === 'tally');
  assert.deepEqual(sec.groups.map((g) => g.title), ['Player of the week', 'Best manager']);
  assert.deepEqual(sec.groups[0].rows.map((r) => [r.name, r.count, r.sub]), [['J. Coker', 2, 'Weeks 1, 3']]);
  assert.equal(sec.groups[1].rows[0].isYou, true);
  assert.equal(sec.note, 'Counted from the 3 of 14 weeks with stored awards.');
  assert.equal(reviewSectionParts(sec)[0].text, 'Player of the week J. Coker 2');
});

test('old saves and empty tallies add no section', () => {
  assert.equal(reviewAwardTally(null), null);
  assert.equal(reviewAwardTally({ weeks_counted: 0, awards: [] }), null);
  assert.deepEqual(buildSimReviewSections({ review: {} }), []);
  assert.deepEqual(buildSimReviewSections({ review: { award_tally: tally } }).map((s) => s.id), ['weekly-awards']);
});
