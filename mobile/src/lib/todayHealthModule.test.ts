import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Guard: Today has the injury-impact module in the same slot as web (below the scores and lineup, above the switch prompt and the checklist). */
const ROOT = join(import.meta.dirname, '..');
const dashboard = readFileSync(join(ROOT, 'screens/DashboardScreen.tsx'), 'utf8');

test('Today renders TodayHealthModule between the other-leagues strip and the switch prompt, from the team snapshot', () => {
  const health = dashboard.indexOf('<TodayHealthModule snapshot={teamSnapshot}');
  assert.ok(health > 0, 'TodayHealthModule missing on Today');
  assert.ok(dashboard.indexOf('<TodayOtherLeagues') < health);
  assert.ok(health < dashboard.indexOf('<SwitchToFullToolsPrompt />'));
});

test('the module is compact (CompactModule), shows player photos (PlayerListRow) and colors by injuryChipView only', () => {
  const source = readFileSync(join(ROOT, 'components/TodayHealthModule.tsx'), 'utf8');
  assert.match(source, /<CompactModule/);
  assert.match(source, /headshotId=\{p\.player_id/);
  assert.match(source, /injuryChipView\(/);
});
