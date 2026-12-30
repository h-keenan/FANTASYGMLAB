import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Small chips sit on translucent glass rows over the animated page background. An opaque page-colour fill on one is a black box
// around it (League Rankings "ROSTER POWER"), and a filled badge with no inset puts its text against the fill's edge (the "You" tag).

const read = (rel: string) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url).href), 'utf8');

function styleBlock(src: string, name: string): string {
  const at = src.indexOf(`${name}: {`);
  assert.ok(at >= 0, `${name} style exists`);
  return src.slice(at, src.indexOf('}', at));
}

test('chips on glass rows are tinted, not filled with the opaque page colour', () => {
  const teams = read('screens/TeamsScreen.tsx');
  // The per-team rank pills went with the second list (one list under the switch); no chip is drawn on this screen any more.
  assert.ok(!/rankPill|countPill/.test(teams), 'no rank/count pill on the Teams screen');
  assert.ok(!/colors\.background\b/.test(styleBlock(read('components/ViewModeToggle.tsx'), 'track')), 'ViewModeToggle track must not use colors.background');
});

test('a solid ToneBadge has its own horizontal inset', () => {
  const badge = read('components/ToneBadge.tsx');
  assert.match(styleBlock(badge, 'solid'), /paddingHorizontal/);
  assert.match(badge, /styles\.solid/);
});

test('page roots that sit on the screen background do not paint an opaque fill over it', () => {
  for (const rel of ['screens/GamesScreen.tsx', 'components/SimLobbyViews.tsx', 'screens/GuessThePlayerLeaderboardScreen.tsx', 'components/friends/FriendParts.tsx']) {
    assert.ok(!/colors\.background\b/.test(styleBlock(read(rel), 'root')), `${rel} root must be transparent`);
  }
});
