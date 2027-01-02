import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  TRADE_CARD,
  tradeJoin,
  tradeListRowText,
  tradeListValue,
  tradeQuietLine,
  tradeSideLabels,
  tradeSideTotal,
  tradeValueLine,
  tradeVerdictWords,
} from './tradeCard.ts';

test('every band that exists maps to plain words, and none reads "fair" unless it is', () => {
  const bands: [string, string, string][] = [
    ['Favorable', 'Good trade for you', 'A good offer for you'],
    ['Fair', 'Fair trade', 'A fair offer'],
    ['Slight Overpay', 'You pay a bit extra', 'They offer a bit less'],
    ['Major Overpay', 'You pay too much', 'They offer much less'],
    ['SMASH ACCEPT', 'Great trade for you', 'A great offer for you'],
    ['ACCEPT', 'Good trade for you', 'A good offer for you'],
    ['FAIR / PREFERENCE', 'Fair trade', 'A fair offer'],
    ['COUNTER', 'You pay a bit extra', 'They offer a bit less'],
    ['DECLINE', 'You pay too much', 'They offer much less'],
    ['HARD DECLINE', 'You pay too much', 'They offer much less'],
  ];
  for (const [band, idea, offer] of bands) {
    assert.equal(tradeVerdictWords(band, 'idea'), idea, band);
    assert.equal(tradeVerdictWords(band, 'offer'), offer, band);
  }
  for (const band of ['Slight Overpay', 'Major Overpay', 'COUNTER', 'DECLINE', 'HARD DECLINE']) {
    assert.ok(!/fair/i.test(tradeVerdictWords(band) ?? ''), band);
  }
});

test('an unknown or missing band gives no title instead of a guess', () => {
  assert.equal(tradeVerdictWords(null), null);
  assert.equal(tradeVerdictWords(''), null);
  assert.equal(tradeVerdictWords('Interesting'), null);
});

test('the value line: green for a gain, muted (never red) for a loss, even at zero, nothing when missing', () => {
  assert.deepEqual(tradeValueLine(400), { text: '+400 value for you', tone: 'positive' });
  assert.deepEqual(tradeValueLine(-60), { text: '-60 value for you', tone: 'muted' });
  assert.deepEqual(tradeValueLine(0), { text: 'Even value', tone: 'neutral' });
  assert.deepEqual(tradeValueLine(0.4), { text: 'Even value', tone: 'neutral' });
  assert.deepEqual(tradeValueLine(1700), { text: '+1,700 value for you', tone: 'positive' });
  assert.equal(tradeValueLine(null), null);
  assert.equal(tradeValueLine(undefined), null);
  assert.equal(tradeValueLine(Number.NaN), null);
});

test('a side total needs every value, so a pick without one never makes it read low', () => {
  assert.equal(tradeSideTotal([1000, 300]), '1,300');
  assert.equal(tradeSideTotal([1000, null]), null);
  assert.equal(tradeSideTotal([]), null);
});

test('side labels: you get first, team names for a deal between other teams', () => {
  assert.deepEqual(tradeSideLabels(), { get: 'You get', send: 'You send' });
  assert.deepEqual(tradeSideLabels(null, true), { get: 'You got', send: 'You sent' });
  assert.deepEqual(tradeSideLabels({ getTeam: 'Harbor Foxes', sendTeam: 'Granite Lake Otters' }), { get: 'Harbor Foxes get', send: 'Granite Lake Otters get' });
  assert.deepEqual(tradeSideLabels({ getTeam: 'Harbor Foxes', sendTeam: 'Granite Lake Otters' }, true), { get: 'Harbor Foxes got', send: 'Granite Lake Otters got' });
});

test('list rows: the main player first, a side with no names leaves its line out', () => {
  assert.deepEqual(tradeListRowText(['Cole Hart'], ['Sam Rivers', 'Ty Boone']), { get: 'Get Cole Hart', send: 'Send Sam Rivers, Ty Boone' });
  assert.deepEqual(tradeListRowText([], ['Max Ellison']), { get: null, send: 'Send Max Ellison' });
  assert.deepEqual(tradeListValue(800), { text: '+800', tone: 'positive' });
  assert.deepEqual(tradeListValue(-60), { text: '-60', tone: 'muted' });
  assert.equal(tradeListValue(null), null);
});

test('joins drop empty parts, sizes are the module numbers', () => {
  assert.equal(tradeJoin(['3-6', null, 'needs a running back']), '3-6, needs a running back');
  assert.equal(tradeJoin([null, '']), null);
  assert.equal(tradeQuietLine(['High confidence', null]), 'High confidence');
  assert.equal(tradeQuietLine(['Low confidence', 'Use caution']), 'Low confidence · Use caution');
  assert.equal(TRADE_CARD.photo, 44);
  assert.equal(TRADE_CARD.rowMin, 64);
  assert.equal(TRADE_CARD.title, 22);
});
