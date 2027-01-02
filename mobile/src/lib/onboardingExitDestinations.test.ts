// App Review rejected "Done"/"Skip" that looked dead (2.1(a), build 62). Every way out of the first-run cards must name a real place.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { ALL_ROUTES } from '../navigation/routeTable.ts';
import { isFriendCreateUrl, joinCodeFromUrl } from './friendLeagues.ts';
import { GUIDE_APP_ROUTE } from './firstLeagueGuide.ts';
import { ADVANCED_STEPS, BEGINNER_STEPS, PRACTICE_APP_URL } from './onboardingFlow.ts';
import { leaveOnboarding } from './onboardingExit.ts';
import { isSimQuickStartUrl } from './simDeepLink.ts';
import { tryTabFromUrl } from './tryDeepLink.ts';

const screen = readFileSync(join(process.cwd(), 'src/screens/OnboardingScreen.tsx'), 'utf8');

test('Skip, Done and Finish always reset to a registered route, replay or not', () => {
  for (const canGoBack of [true, false]) for (const isReplay of [true, false]) {
    const moves: string[] = [];
    leaveOnboarding({ canGoBack: () => canGoBack, goBack: () => moves.push('back'), reset: (s: { routes: { name: string }[] }) => moves.push(`reset:${s.routes[0].name}`) }, { isReplay });
    assert.equal(moves.length, 1, 'exactly one move, never none');
    if (moves[0].startsWith('reset:')) assert.ok(ALL_ROUTES.includes(moves[0].slice(6)));
  }
});

test('the exits in the screen: Skip, Next/Finish and the Done of a replay all leave through leaveOnboarding', () => {
  const skip = screen.slice(screen.indexOf('const onSkip'), screen.indexOf('const finish'));
  assert.ok(skip.includes('leaveOnboarding(navigation, { isReplay: true })'));
  assert.ok(skip.includes('leaveOnboarding(navigation, { isReplay: false, complete: completeOnboarding })'));
  const fin = screen.slice(screen.indexOf('const finish'), screen.indexOf('const finishAndOpen'));
  assert.ok(fin.includes('leaveOnboarding(navigation, { isReplay: true })'));
  assert.ok(fin.includes('leaveOnboarding(navigation, { isReplay: false, complete })'));
  // The primary button on the last card finishes; every other card moves on.
  const primary = screen.slice(screen.indexOf('const onPrimary'), screen.indexOf('const onMomentumScrollEnd'));
  assert.equal((primary.match(/if \(isLast\) finish\(\)/g) ?? []).length, 2);
});

test('every navigate() in the screen names a registered route, and every link it opens is one the app handles', () => {
  for (const m of screen.matchAll(/navigation\.navigate\('(\w+)'/g)) assert.ok(ALL_ROUTES.includes(m[1]), m[1]);
  assert.ok(ALL_ROUTES.includes(GUIDE_APP_ROUTE));
  assert.match(screen, /navigation\.navigate\(GUIDE_APP_ROUTE\)/);
  const sample = /const SAMPLE_APP_URL = '([^']+)'/.exec(screen)?.[1];
  assert.ok(sample);
  assert.ok(tryTabFromUrl(sample), 'the sample link opens the sample league');
  assert.ok(isSimQuickStartUrl(PRACTICE_APP_URL), 'the practice link opens the practice season');
  assert.ok(isFriendCreateUrl('fantasygmlab://friends/new'));
  assert.ok(joinCodeFromUrl('fantasygmlab://join/ABC123'));
  for (const m of screen.matchAll(/finishAndOpen\(([^)]*)\)/g)) {
    assert.match(m[1], /_URL|`fantasygmlab:\/\/join\/\$\{code\}`/, m[1]);
  }
});

test('the last card of every path has its own way out, and no earlier card is a dead end', () => {
  for (const steps of [BEGINNER_STEPS, ADVANCED_STEPS]) {
    assert.equal(steps[steps.length - 1], 'connect');
    // The connect card has a footer of its own: Connect <platform> (hands the picked platform to Add a league) and the sample league link.
    assert.ok(screen.includes('completeOnboardingToAddLeague({ platform: connectPlatform'));
    assert.match(screen, /<Button label=\{SAMPLE_TRY_LABEL\} variant="ghost" onPress=\{\(\) => finishAndOpen\(SAMPLE_APP_URL\)\} \/>/);
    // Plans (the other card without a footer button) continues to the next card, which exists because it is not last.
    assert.notEqual(steps[steps.length - 1], 'plans');
    assert.ok(steps.indexOf('plans') < steps.length - 1);
  }
  // The start card (the other beginner card without the shared footer button) has two buttons of its own: Connect my league goes on to the
  // connect card, and the practice season opens through startPractice.
  assert.match(screen, /currentKey !== 'connect' && currentKey !== 'plans' && currentKey !== 'start'/);
  assert.match(screen, /const haveLeague = \(\) => goTo\(stepKeys\.indexOf\('connect'\)\)/);
  assert.match(screen, /<Button label=\{CONNECT_CTA\} onPress=\{haveLeague\} \/>/);
  assert.match(screen, /<Button label=\{START_PRACTICE_LABEL\} variant="secondary" onPress=\{startPractice\} \/>/);
  // The guide link moved here from the connect card.
  assert.match(screen, /<Button label=\{GUIDE_CARD_CTA\} variant="ghost" onPress=\{\(\) => navigation\.navigate\(GUIDE_APP_ROUTE\)\} \/>/);
});
