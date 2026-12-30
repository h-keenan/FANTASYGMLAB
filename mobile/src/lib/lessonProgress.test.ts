import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createLessonSaver } from './lessonProgress.ts';

const flush = () => new Promise((r) => setTimeout(r, 0));

test('saves on the first pick and never again once it went through', async () => {
  let calls = 0;
  const saver = createLessonSaver(async () => { calls += 1; }, () => {});
  saver.onPick();
  await flush();
  saver.onPick();
  assert.equal(calls, 1);
});

test('a failed save is said, and the next pick really retries', async () => {
  let calls = 0;
  const states: boolean[] = [];
  const saver = createLessonSaver(async () => { calls += 1; if (calls === 1) throw new Error('down'); }, (f) => states.push(f));
  saver.onPick();
  await flush();
  assert.equal(states.at(-1), true);
  saver.onPick();
  assert.equal(states.at(-1), false);
  await flush();
  saver.onPick();
  assert.equal(calls, 2);
});

test('no second save while one is in flight', () => {
  let calls = 0;
  const saver = createLessonSaver(() => { calls += 1; return new Promise(() => {}); }, () => {});
  saver.onPick();
  saver.onPick();
  assert.equal(calls, 1);
});
