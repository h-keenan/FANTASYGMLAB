import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

/** Guard: a page that needs a league never tells a person with none to "open a league from Home"; it explains and leads to Add league. */
const ROOT = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

test('no screen says "Open a league from Home" or "Select a league first"', () => {
  for (const file of ['screens/MoreScreen.tsx', 'screens/FeaturesScreen.tsx', 'screens/PlayScreen.tsx']) {
    assert.doesNotMatch(read(file), /Select a league first|Open a league from Home/, file);
  }
});

test('the prompt names why and leads to Add league', () => {
  const source = read('lib/noLeaguePrompt.ts');
  assert.match(source, /navigate\('Home', \{ openAddLeague: true \}\)/);
  assert.match(source, /haven't connected one yet/);
});

test('Play, Account and the feature list use the shared prompt', () => {
  for (const file of ['screens/MoreScreen.tsx', 'screens/FeaturesScreen.tsx', 'screens/PlayScreen.tsx']) assert.match(read(file), /useNoLeaguePrompt\(\)/, file);
});

test('a person whose leagues are all from other sites is told that, never "you have not connected one"', () => {
  const source = read('lib/noLeaguePrompt.ts');
  assert.match(source, /messageOtherSitesOnly: \(what: string\) => `[^`]*other sites[^`]*`/);
  assert.ok(!/messageOtherSitesOnly[^\n]*haven't connected/.test(source));
  for (const file of ['screens/PlayScreen.tsx', 'screens/MoreScreen.tsx']) assert.match(read(file), /promptNoLeague\([^)]*saved\.length > 0/, file);
});
