import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url).href), 'utf8');

/**
 * Pages hide their own tab row when the bottom bar says it is there (useBottomPillContext). So the bar has to draw what they handed it,
 * and only the page on screen may hand it anything. Without this, Social and a friends league's draft room had no tabs at all.
 */
test('the footer draws the tabs a page registered, ahead of the section tabs', () => {
  const footer = read('../components/AppFooter.tsx');
  assert.match(footer, /const registered = usePillState\(\)\.ctx;/);
  assert.match(footer, /registered \?\? footerPageContext\(/);
});

test('only the page on screen registers its tabs', () => {
  assert.match(read('./useBottomPillContext.ts'), /setPillContext\(who, focused \? ctx : null\)/);
});

test('signing in from an invite reopens the invite and joins nobody by itself', () => {
  const invite = read('../components/friends/FriendInvite.tsx');
  assert.match(invite, /setPendingJoin\(\{ code, teamName: '', reopen: true \}\)/);
  assert.match(invite, /pending\.code === code && !pending\.reopen/);
});
