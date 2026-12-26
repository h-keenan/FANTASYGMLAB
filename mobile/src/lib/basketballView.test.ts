// Run with: node --experimental-strip-types --test src/lib/basketballView.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BB_COPY,
  bbCardView,
  bbDateRange,
  bbGameLine,
  bbHeadline,
  bbIntro,
  bbLocksIn,
  bbReplacePick,
  bbScreen,
  bbSheetView,
  bbStepLabel,
  bbWeekScore,
} from './basketballView.ts';
import { game, pick, week } from './basketballFixtures.ts';

const TZ = 'America/New_York';

test('formats the game line and the lock countdown', () => {
  assert.equal(bbGameLine(game('g', '2027-01-07T02:00:00Z'), TZ), 'Wed at DEN, 9:00 pm');
  assert.equal(bbGameLine(game('g', '2027-01-08T00:30:00Z', { is_home: true, opponent_team_id: 'CHI' }), TZ), 'Thu vs CHI, 7:30 pm');
  assert.equal(bbLocksIn(100800), 'Locks in 1d 4h');
  assert.equal(bbLocksIn(79200), 'Locks in 22h');
  assert.equal(bbLocksIn(600), 'Locks in 10m');
  assert.equal(bbLocksIn(5), 'Locks in under a minute');
  assert.equal(bbLocksIn(null), '');
});

test('takes every count from the response', () => {
  for (const n of [1, 3, 11]) {
    const picks = Array.from({ length: n }, (_, i) => pick(`p${i}`, `Player ${i}`));
    assert.equal(bbHeadline(picks), `${n} ${n === 1 ? 'player' : 'players'}, ${n} ${n === 1 ? 'pick' : 'picks'}`);
  }
  const five = pick('b', 'B', { options: ['1', '2', '3', '4', '5'].map((i) => game(i, '2027-01-07T02:00:00Z')) });
  assert.ok(bbSheetView(five, TZ).meta.includes('5 games this week'));
});

test('date range and screen states', () => {
  assert.equal(bbDateRange({ start_utc: '2027-01-05T05:00:00Z', end_utc: '2027-01-12T05:00:00Z' }, TZ), 'Jan 5 to Jan 11');
  assert.equal(bbScreen(null), 'unavailable');
  assert.equal(bbScreen({ ok: false, reason: 'not_available' }), 'unavailable');
  assert.equal(bbScreen({ ok: true, reason: 'no_season', picks: [] }), 'no_season');
  assert.equal(bbScreen(week([])), 'empty');
  assert.equal(bbScreen(week([pick('a', 'A')])), 'list');
});

test('beginner cards are one line plus Change; advanced adds the Auto or Manual tag', () => {
  const auto = pick('a', 'A');
  const manual = pick('b', 'B', { source: 'user' });
  assert.equal(bbCardView(auto, 'beginner', TZ).sourceTag, '');
  assert.equal(bbCardView(auto, null, TZ).sourceTag, '');
  assert.equal(bbCardView(auto, 'advanced', TZ).sourceTag, BB_COPY.auto);
  assert.equal(bbCardView(manual, 'advanced', TZ).sourceTag, BB_COPY.manual);
  assert.notEqual(bbIntro('advanced'), bbIntro('beginner'));
});

test('Questionable is yellow, Out is red, healthy has no chip', () => {
  assert.equal(bbCardView(pick('a', 'A', { availability: 'questionable' }), null, TZ).chip?.tone, 'warning');
  assert.equal(bbCardView(pick('a', 'A', { availability: 'out' }), null, TZ).chip?.tone, 'danger');
  assert.equal(bbCardView(pick('a', 'A'), null, TZ).chip, null);
});

test('card states and the Keep our pick rule', () => {
  assert.deepEqual(bbCardView(pick('a', 'A', { state: 'locked', can_change: false, locks_in_seconds: null }), null, TZ).status, { text: 'Locked', tone: 'ok' });
  assert.equal(bbCardView(pick('a', 'A', { state: 'settled', points: 38.44, can_change: false }), null, TZ).points, '+38.4');
  assert.equal(bbSheetView(pick('a', 'A'), TZ).canKeep, true);
  assert.equal(bbSheetView(pick('a', 'A', { confirmed: true }), TZ).canKeep, false);
  assert.equal(bbSheetView(pick('a', 'A'), TZ).whyTitle, 'Why we picked Thursday');
  const w = bbReplacePick(week([pick('a', 'A'), pick('b', 'B')]), pick('b', 'B', { confirmed: true }));
  assert.deepEqual(w.picks.map((p) => p.player_id), ['a', 'b']);
});

test('voided, postponed and reopened picks explain themselves', () => {
  const dnp = bbCardView(pick('a', 'Dario Tesfaye', { state: 'voided', void_reason: 'dnp', points: 0 }), null, TZ);
  assert.deepEqual(dnp.notice, { title: 'Your Thu pick was voided', body: 'Dario Tesfaye did not play, so that game does not count. Choose another game. Nothing is lost.' });
  assert.equal(dnp.headline, 'Choose another game');
  const none = bbCardView(pick('a', 'A', { state: 'voided', void_reason: 'late_scratch', can_change: false, options: [], points: 0 }), null, TZ);
  assert.match(none.notice?.body ?? '', /No games are left this week, so this player scores 0\./);
  assert.equal(none.points, '0');
  const g = game('pp', '2027-01-07T11:00:00Z', { status: 'postponed', can_pick: false });
  const post = bbCardView(pick('a', 'A', { game: g, options: [g], reopened: true, locks_in_seconds: 5 }), null, TZ);
  assert.equal(post.status?.text, 'Game postponed');
  assert.equal(post.countdown, '');
  assert.equal(bbCardView(pick('a', 'A', { reopened: true }), null, TZ).status?.text, 'Pick reopened');
  assert.equal(bbCardView(pick('a', 'A'), null, TZ).notice, null);
  assert.equal(BB_COPY.rules.length, 3);
});

test('shared copy has no em-dashes and no projection words', () => {
  const all = JSON.stringify(BB_COPY);
  assert.ok(!all.includes('—'));
  assert.ok(!/\bproj/i.test(all));
});

test('first-run cards: three steps, step labels from the count', () => {
  assert.equal(BB_COPY.firstRunSteps.length, 3);
  assert.equal(bbStepLabel(0, 3), 'Step 1 of 3');
});

test('advanced only: week score once a pick settled, and the game count on an open pick', () => {
  const settled = pick('a', 'A', { state: 'settled', can_change: false, points: 38.4 });
  const w = week([settled, pick('b', 'B')], { week_score: 38.4 });
  assert.equal(bbWeekScore(w, 'advanced'), 'Week score +38.4 points');
  assert.equal(bbWeekScore(w, 'beginner'), '');
  assert.equal(bbWeekScore(week([pick('b', 'B')]), 'advanced'), '');
  assert.equal(bbCardView(pick('b', 'B'), 'advanced', TZ).choices, 'Chosen from 2 games');
  assert.equal(bbCardView(pick('b', 'B'), 'beginner', TZ).choices, '');
  assert.equal(bbCardView(settled, 'advanced', TZ).choices, '');
});
