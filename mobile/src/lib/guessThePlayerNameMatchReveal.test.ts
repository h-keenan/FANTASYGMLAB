import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nameMatchRevealLine } from './guessThePlayerNameMatchReveal.ts';

const slots = { A: { fantasy_points_ppr: 21.4 }, B: { fantasy_points_ppr: 8.2 } };

test('says the lesser-known name had the better week only when it did', () => {
  assert.match(nameMatchRevealLine(true, slots, { famous_slot: 'B', obscure_slot: 'A' }), /lesser-known name actually had the better week/);
  assert.doesNotMatch(nameMatchRevealLine(true, slots, { famous_slot: 'A', obscure_slot: 'B' }), /lesser-known/);
  assert.match(nameMatchRevealLine(false, slots, { famous_slot: 'A', obscure_slot: 'B' }), /^Not quite\. The bigger name had the better week\.$/);
});

test('says nothing about who scored more when the points are missing or tied', () => {
  assert.equal(nameMatchRevealLine(true, undefined, { famous_slot: 'A', obscure_slot: 'B' }), 'Correct!');
  assert.equal(nameMatchRevealLine(false, slots, null), 'Not quite.');
  assert.match(nameMatchRevealLine(true, { A: { fantasy_points_ppr: 5 }, B: { fantasy_points_ppr: 5 } }, { famous_slot: 'A', obscure_slot: 'B' }), /same week/);
});
