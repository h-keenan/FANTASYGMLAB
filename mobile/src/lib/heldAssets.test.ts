// Run with: node --experimental-strip-types --test src/lib/heldAssets.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { heldAssetsLine, remapHeldAssets } from './heldAssets.ts';

const player = (id: string, score: number) => ({ player_id: id, name: `P${id}`, score });
const pick = (id: string, owner: string, score: number) => ({ pick_id: id, label: `Pick ${id}`, owner_roster_id: owner, score });

test('held players and picks take the new read values by id', () => {
  const oldA = player('a', 10);
  const newA = player('a', 99);
  const oldPick = pick('x', '1', 5);
  const newPick = pick('x', '1', 7);
  const result = remapHeldAssets(
    { send: [oldA], receive: [], sendPicks: [oldPick], receivePicks: [] },
    { players: [newA], picks: [newPick], myPlayerIds: new Set(['a']), otherPlayerIds: new Set(), myRosterId: '1' },
  );
  assert.equal(result.held.send[0], newA);
  assert.equal(result.held.sendPicks[0], newPick);
  assert.equal(result.changed, true);
  assert.deepEqual(result.dropped, []);
});

test('a send player no longer on my roster, and a receive player no longer on any other roster, are dropped and named', () => {
  const a = player('a', 1);
  const b = player('b', 1);
  const result = remapHeldAssets(
    { send: [a], receive: [b], sendPicks: [], receivePicks: [] },
    { players: [a, b], picks: [], myPlayerIds: new Set(['m']), otherPlayerIds: new Set(['o']) },
  );
  assert.deepEqual(result.held.send, []);
  assert.deepEqual(result.held.receive, []);
  assert.deepEqual(result.dropped, ['Pa', 'Pb']);
});

test('a pick that changed owner is dropped from the side that lost it', () => {
  const result = remapHeldAssets(
    { send: [], receive: [], sendPicks: [pick('x', '1', 1)], receivePicks: [] },
    { players: [], picks: [pick('x', '2', 1)], myPlayerIds: new Set(), otherPlayerIds: new Set(), myRosterId: '1' },
  );
  assert.deepEqual(result.held.sendPicks, []);
  assert.deepEqual(result.dropped, ['Pick x']);
});

test('a failed picks read or player lookup never empties the trade or blames the rosters', () => {
  const a = player('a', 1);
  const k = pick('x', '1', 1);
  const result = remapHeldAssets(
    { send: [a], receive: [], sendPicks: [k], receivePicks: [] },
    { players: [], picks: null, myPlayerIds: new Set(['a']), otherPlayerIds: new Set(), myRosterId: '1' },
  );
  assert.deepEqual(result.held.send, [a]);
  assert.deepEqual(result.held.sendPicks, [k]);
  assert.deepEqual(result.dropped, []);
  assert.deepEqual(result.unread, ['Pa', 'Pick x']);
  assert.equal(result.changed, false);
  assert.ok(!/rosters changed/.test(heldAssetsLine(result)));
});

test('an unchanged read changes nothing', () => {
  const a = player('a', 1);
  const result = remapHeldAssets(
    { send: [a], receive: [], sendPicks: [], receivePicks: [] },
    { players: [a], picks: [], myPlayerIds: new Set(['a']), otherPlayerIds: new Set() },
  );
  assert.equal(result.changed, false);
});

test('the line is plain and has no dashes', () => {
  assert.equal(heldAssetsLine({ dropped: [], unread: [] }), '');
  assert.match(heldAssetsLine({ dropped: ['A', 'B'], unread: [] }), /A, B\.$/);
  assert.match(heldAssetsLine({ dropped: ['A', 'B', 'C', 'D', 'E'], unread: [] }), /and 2 more/);
  assert.match(heldAssetsLine({ dropped: [], unread: ['A'] }), /Couldn't refresh the value of: A\./);
  assert.ok(!heldAssetsLine({ dropped: ['A'], unread: ['B'] }).includes('\u2014'));
});

test('a refresh whose values did not move is not a change', () => {
  const old = player('a', 10);
  const same = { ...old };
  const result = remapHeldAssets(
    { send: [old], receive: [], sendPicks: [], receivePicks: [] },
    { players: [same], picks: [], myPlayerIds: new Set(['a']), otherPlayerIds: new Set() },
    (a, b) => (a as { score: number }).score === (b as { score: number }).score,
  );
  assert.equal(result.changed, false);
  assert.equal(result.held.send[0], same, 'still re-mapped to the new object');
});

test('a partner change takes out receive assets the new partner does not have', async () => {
  const { dropAssetsNotOnPartner, partnerChangeLine } = await import('./heldAssets.ts');
  const held = { send: [player('s', 1)], receive: [player('x', 1), player('y', 1)], sendPicks: [], receivePicks: [pick('k1', '2', 1), pick('k2', '3', 1)] };
  const r = dropAssetsNotOnPartner(held, '2', new Set(['x']));
  assert.deepEqual(r.held.receive.map((p) => p.player_id), ['x']);
  assert.deepEqual(r.held.receivePicks.map((k) => k.pick_id), ['k1']);
  assert.equal(partnerChangeLine(r.dropped, 'Team Two'), "Taken out of this trade because they are not on Team Two's roster: Py, Pick k2.");
  assert.equal(dropAssetsNotOnPartner(held, '', new Set()).held, held);
});

test('a value-only move is reported as repriced and says plainly that the grade was cleared', () => {
  const result = remapHeldAssets(
    { send: [player('a', 10)], receive: [], sendPicks: [], receivePicks: [] },
    { players: [player('a', 99)], picks: [], myPlayerIds: new Set(['a']), otherPlayerIds: new Set() },
    (x, y) => (x as { score: number }).score === (y as { score: number }).score,
  );
  assert.equal(result.changed, true);
  assert.equal(result.repriced, true);
  assert.deepEqual(result.dropped, []);
  assert.match(heldAssetsLine(result), /Values moved .* Grade the trade again\./);
});

test('an unchanged re-read is not repriced and says nothing', () => {
  const a = player('a', 10);
  const result = remapHeldAssets(
    { send: [a], receive: [], sendPicks: [], receivePicks: [] },
    { players: [a], picks: [], myPlayerIds: new Set(['a']), otherPlayerIds: new Set() },
  );
  assert.equal(result.repriced, false);
  assert.equal(heldAssetsLine(result), '');
});

test('a side whose roster could not be read is never called gone', () => {
  const r = remapHeldAssets(
    { send: [player('a', 1)], receive: [player('b', 1)], sendPicks: [], receivePicks: [] },
    { players: [], picks: [], myPlayerIds: new Set(), otherPlayerIds: new Set() },
  );
  assert.deepEqual(r.dropped, []);
  assert.equal(r.held.send.length, 1);
  assert.equal(r.held.receive.length, 1);
  assert.match(heldAssetsLine(r), /Couldn't refresh/);
});
