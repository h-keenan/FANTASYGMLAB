import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createDraftAnnouncer, joinDraftSpeech, type DraftAnnounceInput } from './draftAnnounce.ts';

const pick = (n: number) => ({ id: String(n), text: `Pick ${n}: Team takes Player ${n}.` });
const input = (extra: Partial<DraftAnnounceInput> = {}): DraftAnnounceInput => ({ picks: [], onClock: false, secondsLeft: 60, turnKey: 1, ...extra });

test('picks made before the screen opened are not read out', () => {
  const a = createDraftAnnouncer();
  assert.deepEqual(a.next(input({ picks: [pick(1), pick(2)] })), { picks: [], alerts: [] });
});

test('each new pick is spoken once', () => {
  const a = createDraftAnnouncer();
  a.next(input({ picks: [pick(1)] }));
  assert.deepEqual(a.next(input({ picks: [pick(1), pick(2)], turnKey: 2 })).picks, [pick(2).text]);
  assert.deepEqual(a.next(input({ picks: [pick(1), pick(2)], turnKey: 2 })).picks, []);
});

test('quick picks that land together are one message', () => {
  const a = createDraftAnnouncer();
  a.next(input());
  const speech = a.next(input({ picks: [pick(1), pick(2), pick(3)], turnKey: 4 }));
  assert.equal(speech.picks.length, 3);
  assert.equal(joinDraftSpeech(speech.picks, speech.alerts), `3 new picks. ${pick(1).text} ${pick(2).text} ${pick(3).text}`);
  assert.equal(joinDraftSpeech([pick(5).text], ['You are on the clock.']), `${pick(5).text} You are on the clock.`);
});

test('your turn is announced once, not on every tick, and again on your next turn', () => {
  const a = createDraftAnnouncer();
  a.next(input());
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 60, turnKey: 2 })).alerts, ['You are on the clock.']);
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 59, turnKey: 2 })).alerts, []);
  a.next(input({ onClock: false, turnKey: 3 }));
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 60, turnKey: 4 })).alerts, ['You are on the clock.']);
});

test('30 and 10 seconds are said once each, on your own clock only', () => {
  const a = createDraftAnnouncer();
  a.next(input({ onClock: true, secondsLeft: 60, turnKey: 2 }));
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 31, turnKey: 2 })).alerts, []);
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 30, turnKey: 2 })).alerts, ['30 seconds left.']);
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 29, turnKey: 2 })).alerts, []);
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 10, turnKey: 2 })).alerts, ['10 seconds left.']);
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 9, turnKey: 2 })).alerts, []);
});

test('somebody else\'s clock is never announced', () => {
  const a = createDraftAnnouncer();
  a.next(input({ onClock: false, secondsLeft: 60, turnKey: 2 }));
  assert.deepEqual(a.next(input({ onClock: false, secondsLeft: 30, turnKey: 2 })).alerts, []);
  assert.deepEqual(a.next(input({ onClock: false, secondsLeft: 10, turnKey: 2 })).alerts, []);
});

test('a short clock that starts under 30 does not announce the mark it started past', () => {
  const a = createDraftAnnouncer();
  a.next(input({ turnKey: 1 }));
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 25, turnKey: 2 })).alerts, ['You are on the clock.']);
  assert.deepEqual(a.next(input({ onClock: true, secondsLeft: 10, turnKey: 2 })).alerts, ['10 seconds left.']);
});

test('opening the room already on the clock says so once', () => {
  const a = createDraftAnnouncer();
  assert.deepEqual(a.next(input({ onClock: true, picks: [pick(1)], turnKey: 2 })), { picks: [], alerts: ['You are on the clock.'] });
  assert.deepEqual(a.next(input({ onClock: true, picks: [pick(1)], turnKey: 2 })).alerts, []);
});
