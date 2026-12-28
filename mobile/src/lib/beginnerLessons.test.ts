import assert from 'node:assert/strict';
import test from 'node:test';

import { LESSONS, LESSON_KEYS, exampleForTeam, lessonAnchor, lessonAnswer, lessonByKey, lessonInitials, lessonsDoneLine, nextLessonKey } from './beginnerLessons.ts';

test('five lessons in the approved order, keys match the server', () => {
  assert.deepEqual(LESSONS.map((l) => l.key), ['lineup', 'points', 'waivers', 'trades', 'week']);
  assert.deepEqual([...LESSON_KEYS], LESSONS.map((l) => l.key));
  assert.equal(lessonAnchor('points'), 'Lesson 2 of 5');
});

test('each lesson has an example, a question, answers with feedback, and no em dash', () => {
  for (const l of LESSONS) {
    assert.ok(l.tryIt.choices.length >= 2, l.key);
    assert.ok(l.tryIt.choices.some((c) => c.correct), l.key);
    for (const c of l.tryIt.choices) assert.ok(c.feedback.length > 10, `${l.key}/${c.key}`);
    assert.ok(!JSON.stringify(l).includes('—'), l.key);
  }
});

test('points lesson: 80 yards and 2 touchdowns is 20 and only 20 is right', () => {
  const l = lessonByKey('points')!;
  assert.equal(80 / 10 + 2 * 6, 20);
  assert.equal(lessonAnswer(l, '20')?.correct, true);
  assert.equal(lessonAnswer(l, '14')?.correct, false);
  assert.equal(lessonAnswer(l, '28')?.correct, false);
  assert.equal(lessonAnswer(l, 'nope'), null);
  assert.match(l.tryIt.hint ?? '', /8 points for the yards, 12 for the touchdowns/);
  const sum = l.example.facts!.filter((f) => !f.strong).reduce((n, f) => n + Number(f.value), 0);
  assert.equal(sum, Number(l.example.facts!.find((f) => f.strong)!.value));
});

test('lineup, waivers and week answers', () => {
  assert.equal(lessonAnswer(lessonByKey('lineup')!, 'swap')?.correct, true);
  assert.equal(lessonAnswer(lessonByKey('lineup')!, 'keep')?.correct, false);
  assert.equal(lessonAnswer(lessonByKey('waivers')!, 'worst')?.correct, true);
  assert.equal(lessonAnswer(lessonByKey('waivers')!, 'first')?.correct, false);
  assert.equal(lessonAnswer(lessonByKey('week')!, 'you')?.correct, true);
  assert.equal(lessonAnswer(lessonByKey('week')!, 'dan')?.correct, false);
});

test('trade lesson has no wrong answer and its example numbers are rated 0 to 100', () => {
  const l = lessonByKey('trades')!;
  assert.ok(l.tryIt.choices.every((c) => c.correct));
  for (const g of l.example.groups!) for (const p of g.players) assert.ok(Number(p.value) >= 0 && Number(p.value) <= 100);
});

test('lesson order helpers', () => {
  assert.equal(nextLessonKey('lineup'), 'points');
  assert.equal(nextLessonKey('week'), null);
  assert.equal(lessonByKey('nothing'), null);
  assert.equal(lessonsDoneLine(['lineup', 'points']), '2 of 5 done');
  assert.equal(lessonsDoneLine(['bogus']), '0 of 5 done');
  assert.equal(lessonInitials('J. Allen'), 'JA');
  assert.equal(lessonByKey('week')!.next, 'Finish lessons');
});

test('every lesson player has a Sleeper id for the photo, and a team pick finds its example player', () => {
  for (const l of LESSONS) for (const p of [...(l.example.players ?? []), ...(l.example.groups?.flatMap((g) => g.players) ?? [])]) assert.match(p.id, /^\d+$/, p.name);
  assert.equal(exampleForTeam('det')?.name, 'J. Gibbs');
  assert.equal(exampleForTeam('DET')?.id, '9221');
  assert.equal(exampleForTeam('ARI'), null);
  assert.equal(exampleForTeam(null), null);
});
