import assert from 'node:assert/strict';
import test from 'node:test';

import { applyChip, hubChips, isChipActive, type ChipIdea } from './tradeHubChips.ts';

const idea = (tag: string, send: string[], receive: string[]): ChipIdea => ({
  impact_tag: tag,
  package: { send: send.map((position) => ({ asset_type: 'player', position })), receive: [...receive.map((position) => ({ asset_type: 'player', position })), { asset_type: 'pick' }] },
});
const ideas = [idea('sell_high', ['WR'], ['RB']), idea('buy_low', ['RB'], ['QB']), idea('sell_high', ['TE'], ['WR'])];

test('one row: All with the count, impact chips that exist, then positions in fantasy order', () => {
  assert.deepEqual(hubChips(ideas).map((c) => c.label), ['All (3)', 'Buy Low (1)', 'Sell High (2)', 'QB', 'RB', 'WR', 'TE']);
  assert.deepEqual(hubChips([]), []);
});

test('position chips are left out when the board has one position or none', () => {
  assert.deepEqual(hubChips([idea('buy_low', ['RB'], ['RB'])]).map((c) => c.label), ['All (1)', 'Buy Low (1)']);
});

test('tapping chips sets, keeps the other kind, and clears on a second tap', () => {
  const chips = hubChips(ideas);
  const sell = chips.find((c) => c.key === 'sell_high')!;
  const wr = chips.find((c) => c.key === 'pos-WR')!;
  let f = applyChip({ impact: null, position: null }, sell);
  assert.deepEqual(f, { impact: 'sell_high', position: null });
  f = applyChip(f, wr);
  assert.deepEqual(f, { impact: 'sell_high', position: 'WR' });
  assert.ok(isChipActive(f, sell) && isChipActive(f, wr) && !isChipActive(f, chips[0]));
  assert.deepEqual(applyChip(f, sell), { impact: null, position: 'WR' });
  assert.deepEqual(applyChip(f, chips[0]), { impact: null, position: null });
  assert.ok(isChipActive({ impact: null, position: null }, chips[0]));
});
