import test from 'node:test';
import assert from 'node:assert/strict';

import { simBestChipLabel, simDraftBestChips, type SimBestRead } from './simDraftBest.ts';
import type { SimGamePlayer, SimPos } from './simGame.ts';

const player = (id: string, pos: string) => ({ id, pos, name: `P${id}` }) as unknown as SimGamePlayer;
const positions = ['QB', 'RB', 'WR'] as SimPos[];

test('a failed read is not "none left"', () => {
  const chips = simDraftBestChips({ QB: { kind: 'failed' }, RB: { kind: 'ok', player: null } }, new Set(), positions);
  assert.equal(chips[0].status, 'failed');
  assert.match(simBestChipLabel(chips[0]), /try again/i);
  assert.equal(chips[1].status, 'none');
  assert.equal(simBestChipLabel(chips[1]), 'No RB left');
  assert.equal(chips[2].status, 'loading');
});

test('a drafted player is dropped at once and not offered again', () => {
  const reads: Record<string, SimBestRead> = { QB: { kind: 'ok', player: player('1', 'QB') }, RB: { kind: 'ok', player: player('2', 'RB') } };
  const chips = simDraftBestChips(reads, new Set(['1']), positions);
  assert.equal(chips[0].player, null);
  assert.equal(chips[0].status, 'loading');
  assert.equal(chips[1].status, 'ready');
  assert.equal(chips[1].player?.id, '2');
});
