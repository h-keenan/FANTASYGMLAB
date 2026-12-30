import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

/**
 * Guard: keyboard avoidance has one home. Android with edge-to-edge on (always, Expo SDK 54) no longer resizes the window for the
 * keyboard, so `behavior={Platform.OS === 'ios' ? 'padding' : undefined}` leaves every Android field under it. Screens, cards and
 * sheets use components/KeyboardAvoid.tsx, never a bare KeyboardAvoidingView.
 */
const ROOT = join(import.meta.dirname, '..');
const HOME = 'components/KeyboardAvoid.tsx';

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(path);
  }
  return out;
}

test('no file uses KeyboardAvoidingView or the iOS-only padding pattern outside KeyboardAvoid', () => {
  const offenders: string[] = [];
  for (const file of walk(ROOT)) {
    const name = relative(ROOT, file).split('\\').join('/');
    if (name === HOME) continue;
    const source = readFileSync(file, 'utf8');
    if (/KeyboardAvoidingView/.test(source) || /Platform\.OS === 'ios' \? 'padding' : undefined/.test(source)) offenders.push(name);
  }
  assert.deepEqual(offenders, [], `use components/KeyboardAvoid instead: ${offenders.join(', ')}`);
});

test('the shared hook listens on Android too', () => {
  const source = readFileSync(join(ROOT, 'lib/useKeyboardHeight.ts'), 'utf8');
  assert.match(source, /keyboardDidShow/);
  assert.doesNotMatch(source, /Platform\.OS !== 'ios'/);
});

test('the form scroll wrappers (friends, lobbies, Sim setup) sit inside the shared keyboard piece', () => {
  for (const name of ['components/friends/FriendParts.tsx', 'components/SimLobbyViews.tsx', 'screens/GmGameScreen.tsx']) {
    const source = readFileSync(join(ROOT, name), 'utf8');
    assert.match(source, /<KeyboardAvoid\b/, `${name} must wrap its form scroll in KeyboardAvoid`);
  }
});
