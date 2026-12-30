import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emitTradeOutcomeAnswered, onTradeOutcomeAnswered } from './tradeOutcomeAnswered.ts';

test('listeners hear an answer until they unsubscribe', () => {
  let heard = 0;
  const off = onTradeOutcomeAnswered(() => {
    heard += 1;
  });
  emitTradeOutcomeAnswered();
  off();
  emitTradeOutcomeAnswered();
  assert.equal(heard, 1);
});
