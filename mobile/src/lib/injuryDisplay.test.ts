// Run with: node --experimental-strip-types --test src/lib/injuryDisplay.test.ts
// (mobile has no jest/test runner configured yet — see backgroundRetry.test.ts
// for why plain Node's built-in test runner is used instead.)
import test from 'node:test';
import assert from 'node:assert/strict';

import { injuryAbbreviation, injuryTone } from './injuryDisplay.ts';

test('null/undefined/empty injury_status reads as neutral, never a fabricated "Healthy" success tone', () => {
  // Regression test for the P0 bug: a player with no injury data (e.g. a
  // push-notification deep link, or an unresolved player lookup) must
  // never be shown with the same green tone as a verified-healthy player.
  assert.equal(injuryTone(null), 'neutral');
  assert.equal(injuryTone(undefined), 'neutral');
  assert.equal(injuryTone(''), 'neutral');
});

test('a literal "Healthy" value still reads as success', () => {
  assert.equal(injuryTone('Healthy'), 'success');
});

test('season-ending / out-of-action designations read as danger', () => {
  // 'IR' is Sleeper's real injury_status value for a season-ending injury
  // (confirmed live for the Jaxson Dart P0 incident this guards against).
  assert.equal(injuryTone('Out'), 'danger');
  assert.equal(injuryTone('IR'), 'danger');
  assert.equal(injuryTone('Doubtful'), 'danger');
});

test('day-to-day designations that are neither healthy nor ruled out read as warning (amber)', () => {
  // Same table as web and the server badge (modules/injury_tone.py).
  assert.equal(injuryTone('Questionable'), 'warning');
  assert.equal(injuryTone('Probable'), 'warning');
});

test('matching is whole-status, never a substring', () => {
  assert.equal(injuryTone('Hamstring'), 'neutral');
  assert.equal(injuryTone('Bye'), 'neutral');
  assert.equal(injuryTone('Inactive'), 'danger');
});

test('injuryAbbreviation maps common statuses to short pill codes', () => {
  assert.equal(injuryAbbreviation('Questionable'), 'Q');
  assert.equal(injuryAbbreviation('QUESTIONABLE'), 'Q');
  assert.equal(injuryAbbreviation('Doubtful'), 'D');
  assert.equal(injuryAbbreviation('Out'), 'OUT');
  assert.equal(injuryAbbreviation('IR'), 'IR');
  assert.equal(injuryAbbreviation('Injured Reserve'), 'IR');
  assert.equal(injuryAbbreviation('Suspended'), 'SUS');
  assert.equal(injuryAbbreviation('Sus'), 'SUS');
  assert.equal(injuryAbbreviation('PUP'), 'PUP');
});

test('injuryAbbreviation never drops an unknown status and is empty for no status', () => {
  assert.equal(injuryAbbreviation('Personal'), 'PER');
  assert.equal(injuryAbbreviation('Note'), 'NOTE');
  assert.equal(injuryAbbreviation(''), '');
  assert.equal(injuryAbbreviation(null), '');
  assert.equal(injuryAbbreviation(undefined), '');
});

import { INJURY_TONE_GOLDEN } from './injuryTone.generated.ts';

test('the TS tone map replays the Python golden rows', () => {
  for (const { status, tone } of INJURY_TONE_GOLDEN) assert.equal(injuryTone(status), tone, status);
});

test('the short pill code is the one table both clients share: Out is OUT, never O', () => {
  assert.equal(injuryAbbreviation('Out'), 'OUT');
  assert.equal(injuryAbbreviation('O'), 'OUT');
  assert.equal(injuryAbbreviation('Questionable'), 'Q');
  assert.equal(injuryAbbreviation('Non-Football Injury'), 'NFI');
  assert.equal(injuryAbbreviation('Hamstring'), 'HAM');
});
