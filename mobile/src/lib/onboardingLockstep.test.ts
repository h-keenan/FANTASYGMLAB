import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { isSimQuickStartUrl } from './simDeepLink.ts';
import { tryTabFromUrl } from './tryDeepLink.ts';
import {
  FEATURE_SAMPLES,
  ADVANCED_STEPS,
  BEGINNER_STEPS,
  PRE_LEVEL_STEPS,
  SPORT_CHOICES,
  SPORTS_SHOWN,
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

test('only the cards up to the level question until a path is chosen; the answer maps to existing experience levels', () => {
  assert.deepEqual(stepsForPath(null), ['welcome', 'sports', 'level']);
  assert.deepEqual(stepsForPath(null), PRE_LEVEL_STEPS);
  assert.deepEqual(stepsForPath('beginner'), BEGINNER_STEPS);
  assert.deepEqual(stepsForPath('advanced'), ADVANCED_STEPS);
  assert.deepEqual(BEGINNER_STEPS, ['welcome', 'sports', 'level', 'team', 'roles', 'how', 'practice', 'plans', 'connect']);
  assert.deepEqual(ADVANCED_STEPS, ['welcome', 'sports', 'level', 'team', 'plans', 'connect']);
  assert.equal(levelForPath('beginner'), 'new_to_fantasy');
  assert.equal(levelForPath('advanced'), 'advanced');
  assert.equal(bucketForPath('beginner'), 'new');
  assert.equal(bucketForPath('advanced'), 'expert');
});

test('only Football is a live sport, and only live sports are shown', () => {
  assert.deepEqual(SPORTS_SHOWN.map((c) => c.key), ['football']);
  assert.deepEqual(SPORT_CHOICES.filter((c) => c.live).map((c) => c.key), ['football']);
});

test('every card has copy without an em-dash and Skip is the one skip label', () => {
  for (const key of BEGINNER_STEPS) {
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
  assert.equal(stepAnchor(0, null), 'Step 1');
  assert.equal(featureAnchor('Matchup', 2, 8), 'Matchup, 3 of 8');
  assert.ok(!JSON.stringify(FEATURE_SAMPLES).includes('—'));
});

test('the screen shows live example cards, not the old static screenshots', () => {
  const screen = readFileSync('src/screens/OnboardingScreen.tsx', { encoding: 'utf8' });
  assert.match(screen, /OnboardingFeatureCard/);
  assert.doesNotMatch(screen, /assets\/onboarding\//);
});
