// Run with: node --experimental-strip-types --test src/lib/basketballRecap.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { BB_RECAP_COPY, bbBuildRecap, bbLesson, bbRecapShareLines, bbWeekIsComplete } from './basketballRecap.ts';
import { game, pick, week } from './basketballFixtures.ts';

const TZ = 'America/New_York';
const short = (n: string) => `${n[0]}. ${n.split(' ').slice(1).join(' ')}`;
const settled = (id: string, name: string, points: number, over = {}) =>
  pick(id, name, { state: 'settled', can_change: false, points, game: game(`${id}-g`, '2027-01-07T11:00:00Z', { is_home: true, opponent_team_id: 'CHI' }), ...over });

test('builds the recap from settled picks only, best first, with the average and the tags', () => {
  const w = week([
    settled('a', 'Dario Tesfaye', 25.3, { reopened: true }),
    settled('b', 'Marcus Vell', 48.2),
    settled('c', 'Jalen Okafor', 41),
    pick('d', 'Open Player'),
    pick('e', 'Voided Player', { state: 'voided', can_change: false, points: 0 }),
  ]);
  const r = bbBuildRecap(w, short, TZ)!;
  assert.deepEqual(r.rows.map((x) => x.name), ['Marcus Vell', 'Jalen Okafor', 'Dario Tesfaye']);
  assert.equal(r.total, '114.5');
  assert.equal(r.countLabel, 'points from 3 picks');
  assert.equal(r.average, 'Average pick: 38.2 points.');
  assert.deepEqual(r.rows.map((x) => x.best), [true, false, false]);
  assert.deepEqual(r.rows.map((x) => x.repicked), [false, false, true]);
  assert.equal(r.rows[0].game, 'Thu vs CHI');
});

test('returns null while nothing has settled and drops the best tag for a single pick', () => {
  assert.equal(bbBuildRecap(week([pick('a', 'A B')]), short), null);
  const one = bbBuildRecap(week([settled('a', 'Ann Bee', 30)]), short, TZ)!;
  assert.equal(one.rows[0].best, false);
  assert.equal(one.lesson, '');
});

test('takes every count from the response, whatever the squad size', () => {
  for (const n of [2, 5, 11]) {
    const picks = Array.from({ length: n }, (_, i) => settled(`p${i}`, `Player ${i}`, 20 + i));
    const r = bbBuildRecap(week(picks), short, TZ)!;
    assert.equal(r.count, n);
    assert.equal(r.rows.length, n);
  }
});

test('knows when the week is complete', () => {
  assert.equal(bbWeekIsComplete(week([])), false);
  assert.equal(bbWeekIsComplete(week([settled('a', 'A B', 1), pick('b', 'C D', { state: 'no_game', game: null })])), true);
  assert.equal(bbWeekIsComplete(week([settled('a', 'A B', 1), pick('b', 'C D', { state: 'voided', can_change: false })])), true);
  assert.equal(bbWeekIsComplete(week([settled('a', 'A B', 1), pick('b', 'C D', { state: 'voided', can_change: true })])), false);
  assert.equal(bbWeekIsComplete(week([settled('a', 'A B', 1), pick('b', 'C D', { state: 'locked' })])), false);
});

test('writes one lesson from why the best pick was chosen', () => {
  assert.match(bbLesson(settled('a', 'Marcus Vell', 48, { reason_code: 'rested' }), short), /M\. Vell scored the most/);
  assert.match(bbLesson(settled('a', 'Marcus Vell', 48, { source: 'user' }), short), /You chose M\. Vell's game/);
  assert.equal(bbLesson(settled('a', 'Marcus Vell', 48, { reason_code: 'something_new' }), short), '');
});

test('copy has no em-dash or emoji, and the share lines are plain', () => {
  const r = bbBuildRecap(week([settled('a', 'Ann Bee', 30), settled('b', 'Cy Dee', 20)]), short, TZ)!;
  const all = JSON.stringify([BB_RECAP_COPY, r, bbRecapShareLines(r, short)]);
  assert.doesNotMatch(all, /\u2014|\u2013/);
  assert.doesNotMatch(all, /\p{Extended_Pictographic}/u);
  assert.deepEqual(bbRecapShareLines(r, short), ['Week 9: 50.0 points from 2 picks.', 'Average pick: 25.0 points.', 'Best pick: A. Bee, 30.0.', 'Play basketball picks on FantasyDesk.']);
});
