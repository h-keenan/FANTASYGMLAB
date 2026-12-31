import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nflKickoffDay, nflSeason } from './seasonYear.ts';

// Same table as tests/test_season_year_rule.py (the server's season_clock.season_from_calendar): the two must agree.
const SERVER_SEASONS: Array<[number, number, number, number]> = [
  [2025, 9, 3, 2024],
  [2025, 9, 4, 2025],
  [2026, 9, 9, 2025],
  [2026, 9, 10, 2026],
  [2026, 12, 31, 2026],
  [2027, 1, 1, 2026],
  [2027, 2, 15, 2026],
  [2027, 9, 8, 2026],
  [2027, 9, 9, 2027],
  [2028, 9, 6, 2027],
  [2028, 9, 7, 2028],
  [2029, 9, 5, 2028],
  [2029, 9, 6, 2029],
];

test('nflSeason matches the server season clock on every date in its table', () => {
  for (const [y, m, d, season] of SERVER_SEASONS) assert.equal(nflSeason(new Date(y, m - 1, d, 12)), season);
});

test('the season does not turn over on January 1', () => {
  assert.equal(nflSeason(new Date(2027, 0, 1)), nflSeason(new Date(2026, 11, 31)));
});

test('kickoff is the Thursday after Labor Day', () => {
  assert.equal(nflKickoffDay(2026).getDate(), 10);
  assert.equal(nflKickoffDay(2027).getDate(), 9);
});
