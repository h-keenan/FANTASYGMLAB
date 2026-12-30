import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Guard: "Connect my league" on the last first-run step must land on Home with the Add League sheet open, not on a bare Home. */
const ROOT = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

test('the Connect button finishes through completeOnboardingToAddLeague', () => {
  assert.match(read('screens/OnboardingScreen.tsx'), /label=\{CONNECT_CTA\} onPress=\{\(\) => finish\(completeOnboardingToAddLeague\)\}/);
});

test('Home consumes the one-shot and opens the sheet through the same path as the openAddLeague param', () => {
  const home = read('screens/HomeScreen.tsx');
  assert.match(home, /consumeAddLeagueAfterOnboarding\(\)/);
  assert.match(home, /route\.params\?\.openAddLeague === true \|\| addLeagueFromOnboarding/);
});
