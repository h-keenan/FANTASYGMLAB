// Run with: node --experimental-strip-types --test src/lib/autoDraft.test.ts
// AUTO DRAFT twin of web-next/src/lib/autoDraft.test.ts: the same pure rules, so the app and the site cannot drift.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  AUTO_DRAFT_COPY,
  AUTO_DRAFT_MODES,
  autoPick,
  biggestNeedPosition,
  clockExpired,
  clockSecondsLeft,
  clockStartAfterReturn,
  clockStartFromServer,
  SIM_RETURN_GRACE_SECONDS,
  clockText,
  livePreviewPick,
  shouldAutoDraftNow,
  type AutoPickCandidate,
} from './autoDraft.ts';

const pool: AutoPickCandidate[] = [
  { id: 'wr1', pos: 'WR', value: 98, adp: 1.2 },
  { id: 'rb1', pos: 'RB', value: 90, adp: 4 },
  { id: 'rb2', pos: 'RB', value: 90, adp: 3 },
  { id: 'te1', pos: 'TE', value: 70, adp: 20 },
];
const needs = [
  { pos: 'QB', have: 1, starters: 1 },
  { pos: 'RB', have: 0, starters: 2 },
  { pos: 'WR', have: 2, starters: 2 },
  { pos: 'TE', have: 0, starters: 1 },
];

test('Best for my team fills the biggest need first; Best value ignores need; team is the default', () => {
  assert.equal(autoPick({ pool, needs, mode: 'team' })?.id, 'rb2');
  assert.equal(autoPick({ pool, needs })?.id, 'rb2');
  assert.equal(autoPick({ pool, needs, mode: 'value' })?.id, 'wr1');
});

test('the queue goes first in both modes and skips taken players', () => {
  for (const mode of ['team', 'value'] as const) {
    assert.equal(autoPick({ pool, needs, mode, queue: ['gone', 'te1', 'rb1'] })?.id, 'te1');
  }
  assert.equal(autoPick({ pool, needs, mode: 'value', queue: [] })?.id, 'wr1');
});

test('tie-breaks, no remaining need, a need with nobody left, empty pool', () => {
  assert.equal(autoPick({ pool: [{ id: 'b', pos: 'RB', value: 5, adp: 2 }, { id: 'a', pos: 'RB', value: 5, adp: 2 }], mode: 'value' })?.id, 'a');
  assert.equal(autoPick({ pool: pool.filter((p) => p.pos === 'RB'), mode: 'value' })?.id, 'rb2');
  assert.equal(autoPick({ pool, needs: needs.map((n) => ({ ...n, have: n.starters })), mode: 'team' })?.id, 'wr1');
  assert.equal(autoPick({ pool: pool.filter((p) => p.pos !== 'RB'), needs, mode: 'team' })?.id, 'te1');
  assert.equal(autoPick({ pool: [], needs, mode: 'team', queue: ['x'] }), null);
  assert.equal(biggestNeedPosition(needs, []), null);
});

test('clock countdown, expiry, and the switch toggling on and off mid-draft', () => {
  assert.equal(clockSecondsLeft(0, 18_000), 72);
  assert.equal(clockText(72), '01:12');
  assert.equal(clockSecondsLeft(0, 999_000), 0);
  assert.equal(clockExpired({ secondsLeft: 0, onClock: true, complete: false, busy: false }), true);
  assert.equal(clockExpired({ secondsLeft: 1, onClock: true, complete: false, busy: false }), false);
  assert.equal(clockExpired({ secondsLeft: 0, onClock: false, complete: false, busy: false }), false);
  assert.equal(clockExpired({ secondsLeft: 0, onClock: true, complete: false, busy: true }), false);
  assert.equal(clockExpired({ secondsLeft: 0, onClock: true, complete: true, busy: false }), false);
  const turn = { onClock: true, complete: false, busy: false };
  assert.equal(shouldAutoDraftNow({ enabled: false, ...turn }), false);
  assert.equal(shouldAutoDraftNow({ enabled: true, ...turn }), true);
  assert.equal(shouldAutoDraftNow({ enabled: false, ...turn }), false);
  assert.equal(shouldAutoDraftNow({ enabled: true, ...turn, busy: true }), false);
});

test('Sleeper preview: team is the top recommendation, value the top base value', () => {
  const recs = [{ player_id: 'r1', name: 'A. Rec', position: 'RB', team: 'ATL' }];
  const rankings = [
    { player_id: 'x', name: 'X. One', position: 'WR', team: 'CIN', base_value: 80, overall_rank: 2 },
    { player_id: 'y', name: 'Y. Two', position: 'WR', team: 'LAR', base_value: 80, overall_rank: 1 },
  ];
  assert.equal(livePreviewPick(recs, rankings, 'team')?.player_id, 'r1');
  assert.equal(livePreviewPick(recs, rankings, 'value')?.player_id, 'y');
  assert.equal(livePreviewPick([], [], 'team'), null);
});

test('copy lint: no em-dash, emoji, exclamation or Premium; Sleeper read-only is plain', () => {
  const all = [...Object.values(AUTO_DRAFT_COPY), ...AUTO_DRAFT_MODES.flatMap((m) => [m.label, m.note])];
  for (const text of all) {
    assert.doesNotMatch(text, /[—–]|&mdash;|--/);
    assert.doesNotMatch(text, /[\u{1F000}-\u{1FAFF}\u{2705}\u{274C}\u{2728}\u{26A0}]/u);
    assert.doesNotMatch(text, /!|Premium/);
  }
  assert.match(AUTO_DRAFT_COPY.sleeper, /Sleeper drafts are read-only/);
  assert.deepEqual(AUTO_DRAFT_MODES.map((m) => m.label), ['Best for my team', 'Best value']);
});

test('coming back from the background leaves a fair grace on the pick clock', () => {
  assert.equal(clockStartAfterReturn(0, 10_000), 0);
  assert.equal(clockSecondsLeft(clockStartAfterReturn(0, 200_000), 200_000), SIM_RETURN_GRACE_SECONDS);
  assert.equal(clockSecondsLeft(clockStartAfterReturn(0, 80_000), 80_000), SIM_RETURN_GRACE_SECONDS);
});

test('the pick clock shows the seconds the server says are left, whatever the device clock reads', () => {
  for (const now of [0, 1_700_000_000_000, 5_000_000_000_000]) {
    const start = clockStartFromServer({ seconds_left: 42, total: 90 }, now);
    assert.notEqual(start, null);
    assert.equal(clockSecondsLeft(start as number, now), 42);
  }
});

test('a person who was away gets a fresh full clock; no stamp means the caller starts its own', () => {
  assert.equal(clockSecondsLeft(clockStartFromServer({ seconds_left: 90, total: 90 }, 5_000) as number, 5_000), 90);
  assert.equal(clockStartFromServer(null, 5_000), null);
  assert.equal(clockStartFromServer(undefined, 5_000), null);
});

test('the server clock is clamped between none and the full clock', () => {
  assert.equal(clockSecondsLeft(clockStartFromServer({ seconds_left: 500, total: 90 }, 9_000) as number, 9_000), 90);
  assert.equal(clockSecondsLeft(clockStartFromServer({ seconds_left: -5, total: 90 }, 9_000) as number, 9_000), 0);
});
