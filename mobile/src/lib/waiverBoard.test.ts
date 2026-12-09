import assert from 'node:assert/strict';
import { test } from 'node:test';

import { boardColumns, boardHero, boardTile, exploreRows, sortExplore, signalsLine, addDropLine, type WaiverBoard, type WaiverBoardItem } from './waiverBoard.ts';

const item = (id: string, category: WaiverBoardItem['category'], extra: Partial<WaiverBoardItem> = {}): WaiverBoardItem => ({
  player_id: id, name: id, position: 'WR', team: 'HOU', age: 24, status: null, injury_status: null, tier: null, opportunity_label: null,
  score: 3000, position_rank: 20, overall_rank: 50, stale_free_agent: false, injury_replacement_fit: false, injury_replacement_note: '',
  sleeper_trending_add: false, sleeper_trending_add_count: null, sleeper_trending_add_rank: null, opponent: null, opponent_is_home: null,
  opponent_defense_tier: 'weak', overall_rating: null, category, also: [], why: 'because', board_score: 1, value: 3000, value_delta: 500, lineup: {},
  add_drop: { add: { player_id: id, name: id, position: 'WR' }, drop: { player_id: 'cut', name: 'Cut Guy', position: 'WR' }, open_spot: false, no_good_drop: false, why: '' },
  evidence: { ppg: 10, proj_ppg: null, position_rank: 20, opponent: null, opponent_defense_tier: 'weak', usage: null, roster_pct: null, cost: {} },
  signals: [], signals_agree: 4, signals_known: 5, signals_total: 6, ...extra,
} as WaiverBoardItem);

function board(): WaiverBoard {
  const empty = (label: string) => ({ label, count: 0, items: [], empty_reason: 'None. Reason with numbers.' });
  const a = item('a', 'stashes');
  return {
    model_version: 'x', checked: 120, actionable: 100, total: 2, needs: 0, no_need: true,
    counts: { upgrades: 0, stashes: 1, block: 0, streamers: 1, next_year: 0, swap: 0 },
    categories: {
      upgrades: empty('Upgrades'), stashes: { label: 'Stashes', count: 1, items: [a], empty_reason: '' }, block: empty('Block'),
      streamers: { label: 'Streamers this week', count: 1, items: [item('s', 'streamers')], empty_reason: '' }, next_year: empty('Next'), swap: empty('Swap'),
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
  assert.equal(tile?.text, 'Stash: add a, drop Cut Guy');
  assert.equal(tile?.summary, 'No needs, 1 stash, 1 streamer');
  assert.equal(boardTile({ ...b, total: 0, best_move: null }), null);
  assert.equal(boardTile(null), null);
});

test('every category keeps its honest reason and the pair line names the cut', () => {
  const b = board();
  assert.deepEqual(boardColumns(b).map((c) => c.key), ['upgrades', 'stashes', 'block', 'streamers', 'next_year', 'swap']);
  assert.ok(boardColumns(b).every((c) => c.count > 0 || c.empty_reason.length > 0));
  assert.equal(addDropLine(b.best_move!), 'Add a, drop Cut Guy');
  assert.equal(signalsLine(b.best_move!), '4 of 6 signals agree (1 unknown)');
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
