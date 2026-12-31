// Run with: node --experimental-strip-types --test src/lib/gradingRetry.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { GRADING_LINE, GRADING_PAUSES_MS, gradingRetryPause, isSlowOrBusyError } from './gradingRetry.ts';

test('a timeout, a dropped connection and a busy server are slow, not a refusal', () => {
  assert.equal(isSlowOrBusyError({ status: 0, message: 'The request timed out. Check your connection and try again.' }), true);
  assert.equal(isSlowOrBusyError({ status: 503, code: 'server_busy' }), true);
  assert.equal(isSlowOrBusyError({ status: 502 }), true);
  assert.equal(isSlowOrBusyError({ status: 504 }), true);
  assert.equal(isSlowOrBusyError(Object.assign(new Error('x'), { name: 'AbortError' })), true);
});

test('a real refusal shows at once', () => {
  for (const status of [400, 401, 403, 404, 409, 422, 429, 500]) assert.equal(isSlowOrBusyError({ status }), false);
  assert.equal(isSlowOrBusyError(new Error('Cannot read properties of undefined')), false);
  assert.equal(isSlowOrBusyError(null), false);
  assert.equal(isSlowOrBusyError('boom'), false);
});

test('the pause grows each time, then it stops', () => {
  const error = { status: 503, code: 'server_busy' };
  const pauses = [0, 1, 2, 3].map((n) => gradingRetryPause(error, n));
  assert.deepEqual(pauses, [...GRADING_PAUSES_MS]);
  assert.ok(pauses.every((p, i) => i === 0 || (p as number) > (pauses[i - 1] as number)));
  assert.equal(gradingRetryPause(error, GRADING_PAUSES_MS.length), null);
  assert.equal(gradingRetryPause({ status: 404 }, 0), null);
  assert.equal(gradingRetryPause(error, -1), null);
});

test('the line is short and plain', () => {
  assert.equal(GRADING_LINE, 'Grading your season. This can take a few seconds.');
});
