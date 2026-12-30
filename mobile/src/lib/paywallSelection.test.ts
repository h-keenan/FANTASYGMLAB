import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { keepSelectedPackage } from './paywallSelection.ts';

const packs = [{ identifier: 'annual' }, { identifier: 'monthly' }];

test('a refresh keeps the plan the person picked while it is still offered', () => {
  assert.equal(keepSelectedPackage('monthly', packs, 'annual'), 'monthly');
});

test('the default applies on the first load and when the pick is gone', () => {
  assert.equal(keepSelectedPackage(null, packs, 'annual'), 'annual');
  assert.equal(keepSelectedPackage('weekly', packs, 'annual'), 'annual');
  assert.equal(keepSelectedPackage('monthly', [], null), null);
});

test('the paywall loads through the keep rule, not a bare reset', () => {
  const src = readFileSync('src/screens/PaywallScreen.tsx', 'utf8');
  assert.match(src, /setSelectedId\(\(picked\) => keepSelectedPackage\(/);
  assert.doesNotMatch(src, /setSelectedId\(preferred/);
});

test('a font that fails to load does not keep the splash up', () => {
  const app = readFileSync('App.tsx', 'utf8');
  assert.match(app, /const \[fontsLoaded, fontError\] = useFonts/);
  assert.match(app, /if \(!fontsSettled\) \{\s*return null;/);
  assert.doesNotMatch(app, /if \(!fontsLoaded\)/);
});
