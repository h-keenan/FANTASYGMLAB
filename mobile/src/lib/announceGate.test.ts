import assert from 'node:assert/strict';
import { test } from 'node:test';

import { announcesExplicitly, createAnnounceGate } from './announceGate.ts';

test('the text already on screen at first render is never spoken', () => {
  const gate = createAnnounceGate();
  assert.equal(gate.next('Could not sign in.'), null);
  assert.equal(gate.next('Could not sign in.'), null);
});

test('a new message is spoken once, not again on a re-render', () => {
  const gate = createAnnounceGate();
  gate.next(null);
  assert.equal(gate.next('Could not sign in. Try again.'), 'Could not sign in. Try again.');
  assert.equal(gate.next('Could not sign in. Try again.'), null);
  assert.equal(gate.next('Could not sign in. Try again.'), null);
});

test('clearing the message resets, so the same error after a new attempt is spoken again', () => {
  const gate = createAnnounceGate();
  gate.next('');
  assert.equal(gate.next('Wrong code.'), 'Wrong code.');
  assert.equal(gate.next(''), null);
  assert.equal(gate.next('Wrong code.'), 'Wrong code.');
});

test('empty and whitespace text says nothing', () => {
  const gate = createAnnounceGate();
  gate.next('x');
  assert.equal(gate.next('   '), null);
  assert.equal(gate.next(undefined), null);
});

test('a message that changes faster than the gap is dropped, so typing or a tick cannot chatter', () => {
  const gate = createAnnounceGate({ minGapMs: 1000 });
  gate.next(null, 0);
  assert.equal(gate.next('Saving', 100), 'Saving');
  assert.equal(gate.next('Saving.', 200), null);
  assert.equal(gate.next('Saving..', 900), null);
  assert.equal(gate.next('Saved', 1200), 'Saved');
});

test('only iOS announces explicitly; Android relies on its live region, never both', () => {
  assert.equal(announcesExplicitly('ios'), true);
  assert.equal(announcesExplicitly('android'), false);
  assert.equal(announcesExplicitly('web'), false);
});
