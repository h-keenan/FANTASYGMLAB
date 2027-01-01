import assert from 'node:assert/strict';
import { test } from 'node:test';

import { spokenText } from './spokenText.ts';

test('strings, numbers and arrays of them are read as one line', () => {
  assert.equal(spokenText('Saved'), 'Saved');
  assert.equal(spokenText(3), '3');
  assert.equal(spokenText([12, ' players', null, false, ' left']), '12 players left');
});

test('anything holding an element is not spoken', () => {
  assert.equal(spokenText({ type: 'span' }), '');
  assert.equal(spokenText(['a', { type: 'span' }]), '');
  assert.equal(spokenText(undefined), '');
});
