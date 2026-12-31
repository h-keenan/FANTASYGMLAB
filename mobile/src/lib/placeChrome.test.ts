import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (rel: string) => readFileSync(join(import.meta.dirname, '..', rel), 'utf8');

// The app has no component renderer under node:test, so the wiring of the header button, the bar and the switcher is pinned here, next to
// the behaviour tests of the models they draw from (headerPlace, placeSwitcher, placeRoutes).

test('the header carries the place button on a place\'s root pages and the crest on its other pages', () => {
  const header = read('components/AppHeader.tsx');
  assert.match(header, /placeForRoute\(route\.name, route\.params\)/);
  assert.match(header, /placeHere && placeRoot \? \(\s*<PlaceButton place=\{place\} onOpen=\{openSwitcher\} \/>/);
  assert.match(header, /placeHere && !placeRoot \? <PlaceButton compact/);
  // A real league's pages keep their own title component, which opens the same switcher.
  const title = read('components/ScreenHeaderTitle.tsx');
  assert.match(title, /<PlaceSwitcherSheet/);
  assert.match(title, /<PlaceButton compact/);
});

test('the bar follows the place and a Sim tab always has a page to open', () => {
  const footer = read('components/AppFooter.tsx');
  assert.match(footer, /placeBarTabs\(place\)/);
  assert.match(footer, /placeTabTarget\(place, key\)/);
  // An open solo game keeps its own bar and orb: the footer is off for it.
  assert.match(footer, /simOwnsChrome: simOwns \|\| routePlaceIsSolo/);
  assert.match(read('screens/GmGameScreen.tsx'), /\|\| flow\.view === 'setup'/);
});

test('the switcher sheet closes before it navigates, never changes the page by closing, and keeps Try again', () => {
  const sheet = read('components/PlaceSwitcherSheet.tsx');
  const dispatches = sheet.match(/navigationRef\.dispatch|goToPlace\(/g) ?? [];
  const wrapped = sheet.match(/leaveThen\([\s\S]*?(navigationRef\.dispatch|goToPlace\()/g) ?? [];
  assert.equal(wrapped.length, dispatches.length, 'a navigation in the switcher is not behind leaveThen');
  assert.match(sheet, /onPress=\{\(\) => \(r\.current \? close\(\) : leaveThen/);
  assert.match(sheet, /onRetry=\{\(\) => \{ void refetch\(\); if \(model\.simFailed\) reloadSim\(\); \}\}/); // one Try again reloads both lists when both failed
  assert.match(sheet, /model\.simFailed && !failed \?/);
  assert.doesNotMatch(sheet, /['"`]Retry['"`]/);
  assert.match(sheet, /Real leagues/);
  assert.match(sheet, /Fantasy Sim/);
  assert.match(sheet, /Add a league/);
  assert.match(sheet, /Try the sample league/);
  assert.match(sheet, /Value view/);
});

test('switching is one navigation to the remembered page; the stack header never gets a background', () => {
  const nav = read('navigation/placeNavigation.ts');
  assert.equal((nav.match(/navigationRef\.dispatch/g) ?? []).length, 1);
  assert.match(nav, /routeForSwitch\(place\)/);
  assert.doesNotMatch(read('navigation/screenOptions.tsx').split('export function pageOptions')[0] ?? '', /headerBackground\s*:/);
});

test('the Sim home publishes the offers it already read, and the switcher makes only the two list reads', () => {
  assert.match(read('screens/GmGameScreen.tsx'), /publishHomeOffers\(next\.offers\)/);
  const hook = read('lib/useSwitcherSources.ts');
  assert.match(hook, /listMyLeagues/);
  assert.match(hook, /listSimGames/);
  assert.doesNotMatch(hook, /getLeagueHome/);
});
