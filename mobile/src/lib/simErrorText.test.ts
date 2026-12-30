import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SIM_OFFLINE_TEXT, simErrorText } from './simErrorText.ts';
import { simGameDeleteFailure } from './simGame.ts';

test('a dropped connection, timeout or abort says it could not connect, never the raw text', () => {
  assert.equal(simErrorText(new TypeError('Network request failed')), SIM_OFFLINE_TEXT);
  assert.equal(simErrorText(Object.assign(new Error('Aborted'), { name: 'AbortError' })), SIM_OFFLINE_TEXT);
});

test('an API error written for people is shown; any other exception becomes the fallback', () => {
  assert.equal(simErrorText(Object.assign(new Error('That league is full.'), { status: 400 }), 'x'), 'That league is full.');
  assert.equal(simErrorText(Object.assign(new Error('Request failed with status 500'), { status: 500 }), 'fallback'), 'fallback');
  assert.equal(simErrorText(new TypeError("undefined is not an object (evaluating 'a.b')"), 'fallback'), 'fallback');
  assert.equal(simErrorText(null), 'Something went wrong. Try again.');
});

test('a failed game delete never shows a raw network message', () => {
  assert.equal(simGameDeleteFailure(new TypeError('Network request failed')).message, SIM_OFFLINE_TEXT);
  assert.equal(simGameDeleteFailure(new Error('weird')).message, 'Could not delete the game. Try again.');
});
