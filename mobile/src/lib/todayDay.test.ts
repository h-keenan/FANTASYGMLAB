import assert from 'node:assert/strict';
import { test } from 'node:test';

import { todayBigNumbers, todayGames, todayLineupRows, type DayPlayerInput } from './todayDay.ts';

const base = (over: Partial<DayPlayerInput>): DayPlayerInput => ({ name: 'Josh Allen', position: 'QB', team: 'BUF', ...over });
const side = (starters: DayPlayerInput[]) => ({ starters });

test('todayGames: empty offseason, one entry per real game, live first', () => {
  assert.deepEqual(todayGames(null), []);
  const games = todayGames({
    my_team: side([
      base({ team: 'BUF', game_opponent: 'NE', game_is_home: true, game_status: 'in_progress', game_clock_label: 'Q4 2:11', game_team_score: 24, game_opponent_score: 17 }),
      base({ name: 'Tyreek Hill', team: 'NE', game_opponent: 'BUF', game_is_home: false, game_status: 'in_progress' }),
      base({ name: 'Bijan Robinson', team: 'ATL', game_opponent: 'NO', game_is_home: false, game_status: 'scheduled', game_team_score: 0, game_opponent_score: 0 }),
    ]),
    opponent: null,
  });
  assert.deepEqual(games.map((g) => g.key), ['BUF-NE', 'ATL-NO']);
  assert.equal(games[0].home.score, 24);
  assert.equal(games[1].away.score, null);
});

test('todayLineupRows: J. Surname, points once started, projection before', () => {
  const rows = todayLineupRows({
    my_team: side([
      base({ slot: 'QB', game_started: true, actual_points: 21.84, game_status: 'in_progress', game_clock_label: 'Q4 2:11', game_opponent: 'NE', game_is_home: true }),
      base({ name: 'James Cook', position: 'RB', slot: 'RB', projection: { point_estimate: 16.06 } }),
    ]),
    opponent: null,
  });
  assert.equal(rows[0].name, 'J. Allen');
  assert.equal(rows[0].value, '21.8');
  assert.equal(rows[0].sub, 'vs NE, Q4 2:11');
  assert.equal(rows[1].valueKind, 'projected');
});

test('todayBigNumbers: projection before kickoff, live points with projection under after', () => {
  assert.deepEqual(todayBigNumbers({ myProjected: 118.2, opponentProjected: 109, live: { mine: 0, opponent: 0 }, beforeKickoff: true }).me, { big: '118.2', sub: 'projected' });
  assert.deepEqual(todayBigNumbers({ myProjected: 118.2, opponentProjected: 109, live: { mine: 37.9, opponent: 31.2 } }).me, { big: '37.9', sub: '118 projected' });
});
