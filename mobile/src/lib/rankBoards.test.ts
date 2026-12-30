import assert from 'node:assert/strict';
import test from 'node:test';

import { BOARD_PREVIEW_COUNT, RANK_BOARD_CONFIG, RANK_BOARD_ORDER, boardScoreText, boardSecondaryParts, boardSummaryParts, boardToggleLabel, canCollapseBoard, sortByBoard, visibleBoardTeams, type RankBoardTeam } from './rankBoards.ts';

function team(i: number, over: Partial<RankBoardTeam> = {}): RankBoardTeam {
  return {
    roster_id: String(i), team_name: `Team ${i}`, owner_name: `owner${i}`,
    power_rank: i, power_rank_tied: false, franchise_rank: 13 - i, franchise_rank_tied: false, franchise_score: 9000 + i,
    draft_capital_rank: i, draft_capital_rank_tied: false, draft_capital_score: 100 - i, pick_count: 4, first_rounders: 0,
    starter_rank: i, starter_rank_tied: false, starter_score: 5000, bench_rank: i, bench_rank_tied: false, bench_score: 1000,
    age_rank: i, age_rank_tied: false, average_age: 24 + i / 10, ...over,
  };
}
const teams = Array.from({ length: 12 }, (_, i) => team(i + 1));

test('boards keep the website order, titles and notes', () => {
  assert.deepEqual(RANK_BOARD_ORDER, ['franchise', 'draft_capital', 'starter', 'bench', 'age']);
  assert.deepEqual(RANK_BOARD_ORDER.map((k) => RANK_BOARD_CONFIG[k].title), ['Franchise Value', 'Draft Capital', 'Starter Quality', 'Bench Depth', 'Roster Age']);
});

test('sortByBoard orders by the board rank and sinks unranked teams', () => {
  const sorted = sortByBoard([team(1, { franchise_rank: null }), ...teams.slice(1)], 'franchise');
  assert.equal(sorted[0].roster_id, '12');
  assert.equal(sorted[sorted.length - 1].roster_id, '1');
});

test('score text keeps one decimal for age and separators for scores', () => {
  assert.equal(boardScoreText('age', 25.04), '25.0');
  assert.equal(boardScoreText('age', null), '-');
  assert.equal(boardScoreText('franchise', 12345.6), '12,346');
  assert.equal(boardScoreText('bench', null), 'N/A');
});

test('a collapsed board shows the top three plus your own team when below them', () => {
  const ordered = sortByBoard(teams, 'starter');
  assert.deepEqual(visibleBoardTeams(ordered, false, '9').map((t) => t.roster_id), ['1', '2', '3', '9']);
  assert.deepEqual(visibleBoardTeams(ordered, false, '2').map((t) => t.roster_id), ['1', '2', '3']);
  assert.equal(visibleBoardTeams(ordered, true, '9').length, 12);
  assert.equal(visibleBoardTeams(ordered.slice(0, BOARD_PREVIEW_COUNT + 1), false, '').length, 4);
  assert.equal(canCollapseBoard(4), false);
  assert.equal(canCollapseBoard(5), true);
  assert.equal(boardToggleLabel(12, false), 'Show all 12 teams');
  assert.equal(boardToggleLabel(12, true), 'Show top 3');
});

test('summary names the leader and your score, or says you lead', () => {
  const ordered = sortByBoard(teams, 'franchise');
  const other = boardSummaryParts('franchise', ordered, '3');
  assert.equal(other[0].text, '1. Team 12 · 9,012');
  assert.equal(other[1].text, 'You 9,003');
  assert.equal(boardSummaryParts('franchise', ordered, '12').length, 1);
  assert.equal(boardSummaryParts('franchise', ordered, '12')[0].text, 'You lead · 9,012');
  assert.deepEqual(boardSummaryParts('franchise', [], '1'), []);
});

test('row context never repeats the board own rank and draft shows firsts', () => {
  assert.ok(!boardSecondaryParts('franchise', team(1)).some((p) => p.startsWith('Franchise')));
  assert.equal(boardSecondaryParts('draft_capital', team(1, { first_rounders: 2 }))[2], '2 firsts');
  assert.equal(boardSecondaryParts('draft_capital', team(1))[2], 'Picks 4');
});
