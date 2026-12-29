// Run with: node --experimental-strip-types --test src/lib/webParitySmallGuards.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (...parts: string[]) => readFileSync(join(here, '..', ...parts), 'utf8');

test('My Team shows the lineup basis note like the website and has no second Matchup link (the Team strip has the tab)', () => {
  const src = read('screens', 'MyTeamScreen.tsx');
  assert.ok(src.includes("myTeamData.lineup_basis !== 'season_value'"));
  assert.ok(!src.includes('myteam-matchup-link'));
});

test('player news has an All news button that clears the player filter', () => {
  const src = read('screens', 'NewsScreen.tsx');
  assert.ok(src.includes('label="All news"'));
  assert.ok(src.includes('playerId: undefined'));
});

test('League extras has the Name match row, wired to the Name Match prompt', () => {
  assert.ok(read('components', 'LeagueMore.tsx').includes('title="Name match"'));
  assert.ok(read('components', 'GuessThePlayerNameMatchPrompt.tsx').includes('OPEN_NAME_MATCH_EVENT'));
});

test('Games uses the website titles, with the Pro marker kept on What if', () => {
  const src = read('screens', 'GamesScreen.tsx');
  for (const title of ['League playoff odds', 'What if (Pro)', "Pick'em leaderboard"]) assert.ok(src.includes(`title="${title}"`), title);
  assert.ok(src.includes('Season ${data.season}'));
});

test('Draft Center Pick Values is a collapsible module', () => {
  assert.ok(read('screens', 'DraftCenterScreen.tsx').includes('id="draft.pick-values"'));
});
