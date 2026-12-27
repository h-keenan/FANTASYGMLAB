// Run with: node --experimental-strip-types --test src/lib/deskNavigation.test.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { footerActiveTab, footerTabs, footerTabTarget } from './appFooter.ts';
import { isBeginnerMode } from './desk.ts';
import { LEARN_GUIDES } from './learnGuides.ts';
import { decideLaunchRoute } from './launchRoute.ts';

const navigator = readFileSync('src/navigation/RootNavigator.tsx', 'utf8');
const push = readFileSync('src/lib/pushNotifications.ts', 'utf8');

test('the navigator registers The Desk, Edit and Learn, opens on the Desk, and keeps every old route', () => {
  for (const name of ['Desk', 'DeskEdit', 'Learn']) assert.match(navigator, new RegExp(`name="${name}"`), name);
  assert.match(navigator, /launchRoute\?\.name === 'Desk' \? 'Desk' : 'Home'/);
  for (const old of ['Home', 'Dashboard', 'Trades', 'Players', 'MyTeam', 'Matchup', 'Waivers', 'News', 'More', 'Portfolio', 'LeagueDetail', 'Alerts', 'GmPlan']) {
    assert.match(navigator, new RegExp(`name="${old}"`), old);
  }
});

test('Learn links only to screens that are registered', () => {
  for (const g of LEARN_GUIDES) assert.match(navigator, new RegExp(`name="${g.route}"`), g.route);
});

test('every bar tab leads to a registered screen', () => {
  const league = { leagueId: '1', leagueName: 'A' };
  for (const beginner of [false, true]) {
    for (const tab of footerTabs(beginner)) {
      for (const l of [league, null]) {
        const target = footerTabTarget(tab.key, l);
        assert.ok(target, tab.key);
        assert.match(navigator, new RegExp(`name="${target.name}"`), `${tab.key} -> ${target.name}`);
      }
    }
  }
});

test('the orb is not in the bar and no page tabs are folded into it', () => {
  const footer = readFileSync('src/components/AppFooter.tsx', 'utf8');
  assert.doesNotMatch(footer, /GmOrbDisc|BottomPill|requestOrbMenu/);
  assert.match(footer, /setPillBarPresent\(false\)/);
});

test('its menu and search are reachable from rows on The Desk and in More', () => {
  for (const file of ['src/screens/DeskScreen.tsx', 'src/screens/MoreScreen.tsx']) {
    const src = readFileSync(file, 'utf8');
    assert.match(src, /requestOrbMenu/, file);
    assert.match(src, /requestOrbSearch/, file);
  }
});

test('modes: beginner and new_to_fantasy get the Beginner bar, advanced or unset the Advanced one', () => {
  assert.equal(isBeginnerMode('beginner'), true);
  assert.equal(isBeginnerMode('new_to_fantasy'), true);
  assert.equal(isBeginnerMode('advanced'), false);
  assert.equal(isBeginnerMode(null), false);
  assert.equal(footerTabs(isBeginnerMode('beginner')).length, 4);
  assert.equal(footerTabs(isBeginnerMode(null)).length, 5);
  assert.equal(footerActiveTab('Learn', true), 'learn');
});

test('Settings switches the mode at once through the experience level', () => {
  const more = readFileSync('src/screens/MoreScreen.tsx', 'utf8');
  assert.match(more, /desk-mode-setting/);
  assert.match(more, /setExperienceLevel\(next\)/);
});

test('a notification with no target of its own goes to The Desk, and onboarding ends there', () => {
  assert.match(push, /navigationRef\.navigate\('Desk'\)/);
  assert.deepEqual(decideLaunchRoute({ signedIn: true, onboardingComplete: true, trialLapseUnseen: false, pendingPushTap: false, showcaseMode: false }), { name: 'Desk' });
});
