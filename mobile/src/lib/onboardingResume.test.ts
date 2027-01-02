// Run with: node --experimental-strip-types --test src/lib/onboardingResume.test.ts
// Same assertions as web-next/src/lib/onboardingResume.test.ts (parity).
import test from 'node:test';
import assert from 'node:assert/strict';

import { parseResume, resumeIndex, serializeResume } from './onboardingResume.ts';
import { resumeStepAlias, stepsForPath } from './onboardingFlow.ts';

test('round-trips the level answer and the card the person was on', () => {
  const resume = parseResume(serializeResume('beginner', 'how'), stepsForPath);
  assert.deepEqual(resume, { path: 'beginner', step: 'how' });
  assert.equal(resumeIndex(resume!, stepsForPath), 3);
});

test('resumes before the level question with no answer yet', () => {
  assert.deepEqual(parseResume(serializeResume(null, 'level'), stepsForPath), { path: null, step: 'level' });
});

test('ignores a record that no longer fits: unknown path, a card the path does not have, the first card, junk', () => {
  assert.equal(parseResume(serializeResume('advanced', 'roles'), stepsForPath), null);
  assert.equal(parseResume(serializeResume('beginner', 'welcome'), stepsForPath), null);
  assert.equal(parseResume('{"path":"expert","step":"team"}', stepsForPath), null);
  assert.equal(parseResume('not json', stepsForPath), null);
  assert.equal(parseResume(null, stepsForPath), null);
});

test('a step from an older build moves to the one that replaced it; one nothing maps to reads as none', () => {
  const read = (path: 'beginner' | 'advanced', step: string) => parseResume(serializeResume(path, step), stepsForPath, resumeStepAlias);
  assert.deepEqual(read('beginner', 'sports'), { path: 'beginner', step: 'team' });
  assert.deepEqual(read('beginner', 'roles'), { path: 'beginner', step: 'how' });
  assert.deepEqual(read('beginner', 'practice'), { path: 'beginner', step: 'start' });
  assert.deepEqual(read('advanced', 'team'), { path: 'advanced', step: 'plans' });
  assert.equal(read('advanced', 'roles'), null);
  assert.equal(read('beginner', 'gone'), null);
});
