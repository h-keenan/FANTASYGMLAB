import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/**
 * Guard (lib/appHeader.ts rule 1): a page's name shows once. These pages draw their own large title in the body, so the
 * stack header must carry no title of its own (title: ''), and a page the web's header menu covers has that menu in its header.
 */
const ROOT = join(import.meta.dirname, '..');
const options = readFileSync(join(ROOT, 'navigation/screenOptions.tsx'), 'utf8');

function caseBlock(name: string): string {
  const at = options.indexOf(`case '${name}':`);
  assert.ok(at >= 0, `${name} has page options`);
  return options.slice(at, options.indexOf('case ', at + 10));
}

test('pages with their own large title have no header title', () => {
  for (const name of ['Moves', 'YourPlayers', 'Play', 'News', 'Basketball', 'BasketballRecap']) {
    assert.match(caseBlock(name), /title: ''/, `${name} header must not repeat the body title`);
  }
});

test('GM Plan and News carry the header menu like every league page', () => {
  // GM Plan gets it from the header's default for a page with a league (components/AppHeader.tsx), so it sets none of its own.
  assert.doesNotMatch(readFileSync(join(ROOT, 'screens/GmPlanScreen.tsx'), 'utf8'), /LeagueHeaderMenu/);
  assert.match(readFileSync(join(ROOT, 'components/AppHeader.tsx'), 'utf8'), /<DefaultHeaderRight params=\{route\.params\}/);
  assert.match(readFileSync(join(ROOT, 'screens/NewsScreen.tsx'), 'utf8'), /headerRight: \(\) => <LeagueHeaderMenu/);
  assert.match(caseBlock('News'), /headerRight: renderMenuButton/);
});

test('the week recap has no Back button of its own (the header back is the way back)', () => {
  assert.doesNotMatch(readFileSync(join(ROOT, 'screens/BasketballRecapScreen.tsx'), 'utf8'), /BB_RECAP_COPY\.back/);
});
