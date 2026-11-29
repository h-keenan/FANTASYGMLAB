import assert from 'node:assert/strict';
import test from 'node:test';

import { buildLineupFaces, buildStrengthTiles, lineupHealth, needActionLabel, summarizeGroup, tileTone, valueSplitLine } from './myTeamCompact.ts';

const p = (id: string, position: string, score: number, extra = {}) => ({ player_id: id, name: `First ${id}`, position, score, ...extra });

const rows = [
  { position: 'TE', status: 'Upgrade opportunity', tone: 'warning' as const, body: 'te body' },
  { position: 'QB', status: 'Thin', tone: 'danger' as const, body: 'qb body' },
  { position: 'RB', status: 'Strength', tone: 'success' as const, body: 'rb body' },
];
const roster = [p('a', 'QB', 10), p('b', 'RB', 5), p('c', 'RB', 9), p('d', 'RB', 7), p('e', 'RB', 1), p('f', 'TE', 3)];

test('strength tiles: order, no red, short status, level, best faces first', () => {
  const tiles = buildStrengthTiles(rows, roster);
  assert.deepEqual(tiles.map((t) => t.position), ['QB', 'RB', 'TE']);
  assert.equal(tileTone('danger'), 'warning');
  assert.equal(tiles[0].tone, 'warning');
  assert.equal(tiles[2].status, 'Upgrade');
  assert.equal(tiles[1].level, 4);
  assert.equal(tiles[0].level, 2);
  assert.deepEqual(tiles[1].faces.map((f) => f.player_id), ['c', 'd']);
  assert.equal(tiles[1].extra, 2);
});

test('lineup faces: slot, surname, projection, amber flag', () => {
  const faces = buildLineupFaces([
    { ...p('1', 'QB', 100), name: 'Jordan Brissett', slot: 'QB', lineup_points: 17.12, lineup_points_basis: 'projection' as const },
    { ...p('2', 'TE', 50), name: 'Chris Loveland', slot: 'FLEX', injury_label: 'Q', game_started: true, ruled_out: true },
    { ...p('3', 'WR', 1500), name: 'Bo Jones Sr.', slot: 'SUPER_FLEX', lineup_points_basis: 'value' as const },
    { ...p('4', 'RB', 5), name: 'Al Out', slot: 'RB', start_ineligible_reason: 'Out' },
  ]);
  assert.equal(faces[0].slot, 'QB');
  assert.equal(faces[0].surname, 'Brissett');
  assert.equal(faces[0].figure, '17.1');
  assert.equal(faces[0].flag, null);
  assert.equal(faces[1].flag, 'Left game');
  assert.equal(faces[2].slot, 'SF');
  assert.equal(faces[2].surname, 'Jones Sr.');
  assert.equal(faces[3].flag, 'Out');
});

test('groups, health and labels', () => {
  const g = summarizeGroup('bench', 'Bench', Array.from({ length: 8 }, (_, i) => p(String(i), 'WR', i)));
  assert.equal(g.count, 8);
  assert.equal(g.value, 28);
  assert.equal(g.extra, 3);
  assert.equal(g.faces[0].player_id, '7');
  assert.deepEqual(lineupHealth(0, 0), { label: 'All set', tone: 'success' });
  assert.deepEqual(lineupHealth(1, 1), { label: '2 to fix', tone: 'warning' });
  assert.equal(needActionLabel('qb'), 'Find a QB');
  assert.equal(needActionLabel('RB'), 'Find an RB');
  assert.equal(needActionLabel(null), null);
  assert.equal(valueSplitLine([{ label: 'Starters', percent: 60 }, { label: 'Bench', percent: 40 }]), 'Starters 60% · Bench 40%');
});
