import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

// appleAuth.ts imports native modules, so this reads the source: Sign in with Apple must ask for the email only.
// The name is never used by the app, and it is not in the App Privacy answers (docs/app-store-privacy-labels.md).
test('Sign in with Apple does not request the name', () => {
  const src = readFileSync(new URL('./appleAuth.ts', import.meta.url), 'utf8');
  assert.ok(!src.includes('FULL_NAME'));
  assert.ok(src.includes('AppleAuthenticationScope.EMAIL'));
});
