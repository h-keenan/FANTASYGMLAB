import assert from 'node:assert/strict';
import { test } from 'node:test';

import { boardColumns, boardHero, boardTile, exploreRows, sortExplore, signalsLine, signalsConfidence, addDropLine, dropCostLine, bestMoveReason, stashSlot, type WaiverBoard, type WaiverBoardItem } from './waiverBoard.ts';

const item = (id: string, category: WaiverBoardItem['category'], extra: Partial<WaiverBoardItem> = {}): WaiverBoardItem => ({
  player_id: id, name: id, position: 'WR', team: 'HOU', age: 24, status: null, injury_status: null, tier: null, opportunity_label: null,
  score: 3000, position_rank: 20, overall_rank: 50, stale_free_agent: false, injury_replacement_fit: false, injury_replacement_note: '',
  sleeper_trending_add: false, sleeper_trending_add_count: null, sleeper_trending_add_rank: null, opponent: null, opponent_is_home: null,
  opponent_defense_tier: 'weak', overall_rating: null, category, kind: 'now', priority: 0.5, also: [], why: 'because', board_score: 1, value: 3000, value_delta: 500, lineup: {},
  add_drop: { add: { player_id: id, name: id, position: 'WR' }, drop: { player_id: 'cut', name: 'Cut Guy', position: 'WR' }, drop_cost: null, open_spot: false, no_good_drop: false, hold: false, why: '' },
  evidence: { ppg: 10, proj_ppg: null, position_rank: 20, opponent: null, opponent_defense_tier: 'weak', usage: null, roster_pct: null, cost: {} },
  signals: [], signals_agree: 3, signals_known: 4, signals_total: 4, ...extra,
} as WaiverBoardItem);

function board(): WaiverBoard {
  const empty = (label: string) => ({ label, count: 0, items: [], empty_reason: 'None. Reason with numbers.' });
  const a = item('a', 'stashes');
  return {
    model_version: 'x', checked: 120, actionable: 100, total: 2, needs: 0, no_need: true,
    counts: { upgrades: 0, stashes: 1, block: 0, streamers: 1, next_year: 0, dynasty_upside: 0, swap: 0 },
    categories: {
      upgrades: empty('Upgrades'), stashes: { label: 'Stashes', count: 1, items: [a], empty_reason: '' }, block: empty('Block'),
      streamers: { label: 'Streamers this week', count: 1, items: [item('s', 'streamers')], empty_reason: '' }, next_year: empty('Next'), dynasty_upside: empty('Dynasty upside'), swap: empty('Swap'),
    },
    best_move: a, not_shown: [{ category: 'upgrades', label: 'Upgrades', reason: 'None. Reason with numbers.' }],
    fits: { a: 'Stashes' }, cut: { player_id: 'cut', name: 'Cut Guy', value: 2000 },
  };
}

test('hero and tile: a strong roster with only stashes and streamers still has something to do', () => {
  const b = board();
  const hero = boardHero(b);
  assert.equal(hero.headline, 'Strong roster. 2 moves still help you.');
  assert.deepEqual(hero.chips, ['Checked 120 free agents', '0 beat a starter', '0 needs', '2 help elsewhere']);
  const tile = boardTile(b);
  assert.equal(tile?.text, 'Handcuff: add a, drop Cut Guy');
  assert.equal(tile?.summary, 'No needs, 1 streamer, 1 stash');
  assert.equal(boardTile({ ...b, total: 0, best_move: null }), null);
  assert.equal(boardTile(null), null);
});

test('every category keeps its honest reason and the pair line names the cut', () => {
  const b = board();
  assert.deepEqual(boardColumns(b).map((c) => c.key), ['upgrades', 'streamers', 'stashes', 'block', 'next_year', 'dynasty_upside', 'swap']);
  assert.ok(boardColumns(b).every((c) => c.count > 0 || c.empty_reason.length > 0));
  assert.equal(addDropLine(b.best_move!), 'Add a, drop Cut Guy');
  assert.equal(signalsLine(b.best_move!), '3 of 4 signals agree');
});

test('explore rows carry the delta against the cut, the fit category, and sort with blanks last', () => {
  const b = board();
  const players = [item('a', 'stashes', { score: 3000 }), item('z', 'stashes', { score: 5000, ppg: 12 }), item('old', 'stashes', { score: 9000, stale_free_agent: true })];
  const rows = exploreRows(players, b);
  assert.equal(rows.length, 2);
  assert.deepEqual(sortExplore(rows, 'delta').map((r) => r.player.player_id), ['z', 'a']);
  assert.equal(rows.find((r) => r.player.player_id === 'a')?.fits, 'Stashes');
  assert.equal(rows.find((r) => r.player.player_id === 'z')?.delta, 3000);
  assert.equal(exploreRows(players, { ...b, cut: null })[0].delta, null);
});

test('the best-move player is shown once: left out of his category list and its count', () => {
  const b = board();
  const cols = boardColumns(b);
  const ids = cols.flatMap((c) => c.items.map((i) => i.player_id));
  assert.ok(!ids.includes(b.best_move!.player_id));
  assert.ok(ids.includes('s'));
  const stashes = cols.find((c) => c.key === 'stashes')!;
  assert.equal(stashes.items.length, 0);
  assert.equal(stashes.count, 0);
  assert.equal(cols.find((c) => c.key === 'streamers')!.count, 1);
});

test('categories follow the server order and the hold line replaces a fallback cut', () => {
  const b = board();
  const ordered = { ...b, category_order: ['streamers', 'stashes', 'upgrades', 'block', 'next_year', 'dynasty_upside', 'swap'] as WaiverBoard['category_order'] };
  assert.deepEqual(boardColumns(ordered).map((c) => c.key).slice(0, 2), ['streamers', 'stashes']);
  const held = item('h', 'dynasty_upside', { add_drop: { add: { player_id: 'h', name: 'h', position: 'RB' }, drop: null, drop_cost: null, open_spot: false, no_good_drop: true, hold: true, why: 'No good drop: hold your spot.' } });
  assert.equal(addDropLine(held), 'No good drop: hold your spot');
  assert.equal(dropCostLine(held), null);
});

test('a suggested drop shows what you lose, and the best move says why it won', () => {
  const cost = { player_id: 'cut', name: 'Cut Guy', position: 'WR', position_rank: 40, ppg: 7.1, value: 1200, start_share: 0, value_delta: 900, ppg_delta: 1.5, text: 'You lose Cut Guy (WR40, 7.1 ppg, value 1,200). h vs him: +900 value, +1.5 ppg.' };
  const a = item('a', 'upgrades', { best_move_reason: "You're in a playoff race: this week's points come first.", add_drop: { add: { player_id: 'a', name: 'a', position: 'WR' }, drop: { player_id: 'cut', name: 'Cut Guy', position: 'WR' }, drop_cost: cost, open_spot: false, no_good_drop: false, hold: false, why: '' } });
  assert.equal(dropCostLine(a), cost.text);
  assert.equal(bestMoveReason({ best_move: a, priorities: undefined }), "You're in a playoff race: this week's points come first.");
  assert.equal(signalsConfidence({ signals_agree: 3, signals_total: 4 }), 'High confidence');
  assert.equal(signalsConfidence({ signals_agree: 2, signals_total: 4 }), 'Medium confidence');
  assert.equal(signalsConfidence({ signals_agree: 1, signals_total: 4 }), 'Low confidence');
});

test('stash slot: a no-role player is a labelled stash, and there is none without one', () => {
  const b = board();
  assert.equal(stashSlot(b), null);
  const trigg = item('13401', 'dynasty_upside', { name: 'Michael Trigg', position: 'TE', team: 'DAL', age: 24, why: 'Young and valuable.', has_role: false, stash_label: 'Stash, no role yet' });
  const slot = stashSlot({ ...b, stash_pick: trigg });
  assert.equal(slot?.label, 'Stash, no role yet');
  assert.equal(slot?.sub, 'DAL \u00B7 TE \u00B7 Age 24');
  assert.ok(!/need|upgrade/i.test(`${slot?.label} ${slot?.sub}`));
});
