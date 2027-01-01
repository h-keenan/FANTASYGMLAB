import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { gameViews } from './deskView.ts';
import { emptyGamesCopy, gameSections, nflTeamName } from './nflGames.ts';

const game = (over: Record<string, unknown>) => ({ game_id: '2026_17_NE_BUF', away: 'NE', home: 'BUF', state: 'before', kickoff_at: '2026-12-27T18:00:00Z', ...over });

test('the games list groups live, coming up and final, leaving empty groups out', () => {
  const views = gameViews(
    { games: [game({ game_id: '2026_17_A_B', away: 'A', home: 'B', state: 'final' }), game({ game_id: '2026_17_C_D', away: 'C', home: 'D', state: 'live' }), game({ game_id: '2026_17_E_F', away: 'E', home: 'F' })] } as never,
    null,
    Date.now(),
  );
  assert.deepEqual(gameSections(views).map((s) => [s.key, s.games.length]), [['live', 1], ['upcoming', 1], ['final', 1]]);
  assert.deepEqual(gameSections([]), []);
});

test('a team is named by its nickname, with the code as the fallback, and an empty week says why', () => {
  assert.equal(nflTeamName('BUF'), 'Bills');
  assert.equal(nflTeamName('ZZZ'), 'ZZZ');
  assert.equal(emptyGamesCopy('Offseason.').subtitle, 'Offseason.');
  assert.equal(emptyGamesCopy(null).title, 'No games to show right now');
});

test('the screen is a menu page that opens the existing game page', () => {
  const screen = readFileSync(join(import.meta.dirname, '../screens/NflGamesScreen.tsx'), 'utf8');
  assert.match(screen, /navigate\('GameDetail', \{ game: g\.game \}\)/);
  const orb = readFileSync(join(import.meta.dirname, '../components/GmOrb.tsx'), 'utf8');
  assert.match(orb, /label: 'NFL games', route: 'NflGames'/);
});
