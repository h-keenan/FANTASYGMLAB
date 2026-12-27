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
  for (const name of ['Desk', 'DeskSettings', 'DeskEdit', 'Learn']) assert.match(navigator, new RegExp(`name="${name}"`), name);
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

test('the assistant, the menu and the rows that left The Desk are all in More; The Desk keeps only its panels', () => {
  const more = readFileSync('src/screens/MoreScreen.tsx', 'utf8');
  for (const label of ['requestOrbMenu', 'requestOrbSearch', 'Practice season', 'Connect a league', 'Exposure', 'Manage leagues', 'label="News"']) assert.match(more, new RegExp(label), label);
  const desk = readFileSync('src/screens/DeskScreen.tsx', 'utf8');
  assert.doesNotMatch(desk, /requestOrbMenu|Exposure|Manage leagues/);
});

test('Desk settings has the mode, the sections, and Reset to default; the Desk itself has no Edit', () => {
  const settings = readFileSync('src/screens/DeskSettingsScreen.tsx', 'utf8');
  for (const text of ['desk-mode-setting', 'Reset to default', 'moveActions', 'Toggle']) assert.match(settings, new RegExp(text), text);
  const header = readFileSync('src/components/desk/DeskHeader.tsx', 'utf8');
  assert.match(header, /Desk settings/);
  assert.doesNotMatch(header, />Edit</);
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
