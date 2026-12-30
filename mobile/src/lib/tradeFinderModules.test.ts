import assert from 'node:assert/strict';
import test from 'node:test';

import { FINDER_MODULE_TITLES, picksParts, playersParts, wantBackParts } from './tradeFinderModules.ts';

test('module titles are the website titles', () => {
  assert.deepEqual(Object.values(FINDER_MODULE_TITLES), ["Players you'd trade away", "Picks you'd trade away", 'What you want back']);
});

test('players summary counts the selection and names up to three', () => {
  assert.deepEqual(playersParts([], 0, 24).map((p) => p.text), ['Pick from 24 players']);
  assert.deepEqual(playersParts(['A. One', 'B. Two', 'C. Three', 'D. Four'], 4, 24).map((p) => p.text), ['4 selected', 'A. One, B. Two, C. Three']);
});

test('picks summary counts the selection or the picks owned, then the cap', () => {
  assert.deepEqual(picksParts(0, 6, 4).map((p) => p.text), ['6 picks you own', 'Up to 4 per search']);
  assert.deepEqual(picksParts(2, 6, 4).map((p) => p.text), ['2 selected', 'Up to 4 per search']);
});

test('want back summary names the scope', () => {
  assert.equal(wantBackParts('any')[0].text, 'Any return');
  assert.equal(wantBackParts('picks')[0].text, 'Picks back');
  assert.equal(wantBackParts('players')[0].text, 'Players back');
});
