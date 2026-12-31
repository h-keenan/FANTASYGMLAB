import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(rel, 'utf8');

// A refresh must use the value view on screen, and a failed one keeps the data and says so (lib/loadState, RefreshFailedStrip).
test('My Team refresh and focus re-read depend on the lens and show the shared strip on a failed refresh', () => {
  const src = read('src/screens/MyTeamScreen.tsx');
  assert.match(src, /\}, \[queryClient, leagueId, lens\]\),\n  \);/);
  assert.match(src, /\}, \[queryClient, leagueId, lens\]\);\n\n  const myTeamData/);
  assert.match(src, /myTeamQuery\.isRefetchError && myTeamData \? <RefreshFailedStrip/);
});

test('Matchup says when a refresh failed and the guillotine page pulls to refresh without flashing the empty state', () => {
  const src = read('src/screens/MatchupScreen.tsx');
  assert.match(src, /matchupQuery\.isRefetchError \? <RefreshFailedStrip/);
  const guillotine = src.slice(src.indexOf('if (guillotine) {'), src.indexOf('if (!matchup || !matchup.my_team'));
  assert.match(guillotine, /refreshControl=/);
  assert.match(src, /if \(guillotineAsked && guillotineQuery\.isPending\) return <SkeletonPage/);
  assert.match(src, /guillotineQuery\.refetch\(\)/);
  assert.equal((src.match(/hitSlop=\{LINK_HIT_SLOP\}/g) ?? []).length, 2);
});

test('News keys the requested tab on the params object and clears alerts when the league changes', () => {
  const src = read('src/screens/NewsScreen.tsx');
  assert.match(src, /if \(requestedTab\) setTab\(requestedTab\);\n  \}, \[params\]\);/);
  // Another league's alerts are cleared before the new read starts, and a late answer for the old league is dropped.
  assert.match(src, /setAlerts\(null\);\n    setAlertsFailed\(false\);\n    void loadAlerts\(\);/);
  assert.match(src, /if \(playerId \|\| !rosterLeagueId \|\| !rosterNewsAvailable\(rosterLeagueId\)\) return;/);
  assert.match(src, /alertsRef\.current\.league !== forLeague/);
});

test('the Sim lobby list reads again on focus and Back from a gone league pops to the hub instead of stacking a second one', () => {
  const views = read('src/components/SimLobbyViews.tsx');
  assert.match(views, /\}, \[tab, attempt, focused\]\);/);
  assert.match(views, /if \(!focused\) return undefined;/);
  assert.match(views, /error && lobbies !== null \? <RefreshFailedStrip/);
  assert.doesNotMatch(views, /key=\{`\$\{m\.team_name\}-\$\{m\.is_host\}/);
  const detail = read('src/screens/SimLobbyDetailScreen.tsx');
  assert.doesNotMatch(detail, /replace\('SimLobby'\)/);
  assert.equal((detail.match(/popTo\('SimLobby'\)/g) ?? []).length, 2);
});

test('the create-league card comes from lobbyCreateCard, never a fixed "needs Pro" line', () => {
  const views = read('src/components/SimLobbyViews.tsx');
  assert.match(views, /lobbyCreateCard\(options\)/);
  assert.doesNotMatch(views, /Creating a league needs Pro/);
});

test('the orb menu handle has a 44pt target', () => {
  assert.match(read('src/components/GmOrb.tsx'), /onPress=\{closeSheet\}\n\s+hitSlop=\{\{ top: 12, bottom: 12 \}\}/);
});
