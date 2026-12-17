import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { isSimQuickStartUrl } from './simDeepLink.ts';
import { tryTabFromUrl } from './tryDeepLink.ts';
import {
  FEATURE_SAMPLES,
  LEAGUE_PATH_STEPS,
  NEW_PATH_STEPS,
  NFL_TEAMS,
  ONBOARDING_CARDS,
  PRACTICE_APP_URL,
  PRACTICE_WEB_PATH,
  SKIP_LABEL,
  bucketForPath,
  featureAnchor,
  findTeam,
  levelForPath,
  stepAnchor,
  stepsForPath,
} from './onboardingFlow.ts';

// The cards and their copy are ONE module, byte-identical on web and mobile (scripts/check_lib_twins.mjs enforces it in
// CI; this repeats the check next to the app so a mobile-only run catches it too). npm test runs from mobile/.
test('the shared onboarding flow is byte-identical to web', () => {
  const mobile = readFileSync('src/lib/onboardingFlow.ts', { encoding: 'utf8' });
  const web = readFileSync('../web-next/src/lib/onboardingFlow.ts', { encoding: 'utf8' });
  assert.equal(mobile, web);
});

test('card 0 only until a path is chosen; the answer maps to existing experience levels', () => {
  assert.deepEqual(stepsForPath(null), ['level']);
  assert.deepEqual(stepsForPath('new'), NEW_PATH_STEPS);
  assert.deepEqual(stepsForPath('league'), LEAGUE_PATH_STEPS);
  assert.equal(levelForPath('new'), 'new_to_fantasy');
  assert.equal(levelForPath('league'), 'advanced');
  assert.equal(bucketForPath('new'), 'new');
  assert.equal(bucketForPath('league'), 'expert');
});

test('every card has copy without an em-dash and Skip is the one skip label', () => {
  for (const key of [...NEW_PATH_STEPS, ...LEAGUE_PATH_STEPS]) {
    assert.ok(ONBOARDING_CARDS[key].title.length > 0);
    assert.ok(!JSON.stringify(ONBOARDING_CARDS[key]).includes('—'));
  }
  assert.equal(SKIP_LABEL, 'Skip');
});

test('32 NFL teams, found by code only', () => {
  assert.equal(NFL_TEAMS.length, 32);
  assert.equal(findTeam('kc')?.name, 'Kansas City Chiefs');
  assert.equal(findTeam('nope'), null);
});

test('practice uses the existing quick-start deep links', () => {
  assert.equal(isSimQuickStartUrl(PRACTICE_APP_URL), true);
  assert.equal(PRACTICE_WEB_PATH, '/gm-game?quickstart=1');
  assert.equal(tryTabFromUrl('fantasygmlab://try/start-sit'), 'game_plan');
});

test('the screen reads its steps from the shared module and keeps the always-navigate exit', () => {
  const screen = readFileSync('src/screens/OnboardingScreen.tsx', { encoding: 'utf8' });
  assert.match(screen, /from '\.\.\/lib\/onboardingFlow'/);
  assert.match(screen, /leaveOnboarding\(navigation/);
  assert.match(screen, /onPress=\{onSkip\}/);
});

test('the anchor line is sentence case and the replay samples are em-dash free', () => {
  assert.equal(stepAnchor(1, 8), 'Step 2 of 8');
  assert.equal(featureAnchor('Matchup', 2, 8), 'Matchup, 3 of 8');
  assert.ok(!JSON.stringify(FEATURE_SAMPLES).includes('—'));
});

test('the screen shows live example cards, not the old static screenshots', () => {
  const screen = readFileSync('src/screens/OnboardingScreen.tsx', { encoding: 'utf8' });
  assert.match(screen, /OnboardingFeatureCard/);
  assert.doesNotMatch(screen, /assets\/onboarding\//);
});
