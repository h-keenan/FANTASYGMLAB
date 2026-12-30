import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string): string => readFileSync(join(here, '..', p), 'utf8');

test('header: a page with a league gets search, bell and the league menu rows by default, from the one header', () => {
  const header = read('components/AppHeader.tsx');
  assert.match(header, /<DefaultHeaderRight params=\{route\.params\}/);
  assert.match(header, /<LeagueHeaderMenu leagueId=\{league\.leagueId\}/);
});

test('header: no league page lists itself for the plain league menu, so a new page cannot forget it or double it', () => {
  // Only a page with an extra row (Trades, Today) sets its own headerRight, and those pass extras.
  const own = ['screens/MatchupScreen.tsx', 'screens/PlayersScreen.tsx', 'screens/WaiversScreen.tsx', 'screens/MyTeamScreen.tsx', 'screens/TeamsScreen.tsx', 'screens/PlayerDetailScreen.tsx', 'screens/GmPlanScreen.tsx', 'screens/TradeHistoryScreen.tsx', 'screens/GamesScreen.tsx', 'screens/CommissionerScreen.tsx'];
  for (const file of own) assert.doesNotMatch(read(file), /LeagueHeaderMenu/, file);
  for (const file of ['screens/TradesScreen.tsx', 'screens/DashboardScreen.tsx']) assert.match(read(file), /extras=\{/, file);
});

test('header: stackScreenOptions never sets headerBackground (it would cover the header on Android)', () => {
  assert.doesNotMatch(read('navigation/screenOptions.tsx').split('export function pageOptions')[0].replace(/\/\*[\s\S]*?\*\//g, ''), /headerBackground/);
});

test('trade hub: the ideas chip is only registered while the Ideas pane is the active one', () => {
  assert.match(read('screens/TradeHubScreen.tsx'), /useHeaderContext\(routeKey, active && ideaCount > 0/);
  assert.match(read('screens/TradesScreen.tsx'), /<TradeHubScreen [^>]*active=\{activeTab === 'block'\}/);
});

test('status header: it registers its ring and stats with the header like web, and the recap (which shows them itself) turns it off', () => {
  assert.match(read('components/StatusHeader.tsx'), /useHeaderContext\(useRoute\(\)\.key, headerChips \? chipsFromStatus\(model\) : \[\]\)/);
  assert.match(read('components/LeagueRecapPanel.tsx'), /headerChips=\{false\}/);
});
