import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const src = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url).href), 'utf8') as string;

test('an ordinary league invite opened signed out offers sign-in and comes back; it never opens a page the signed-out app does not have', () => {
  const invite = src('../components/friends/FriendInvite.tsx');
  // Signed in: the pending ask is taken once and only a lobby ask joins; any other arrival just opens the lobby. Signed out: the invite screen.
  assert.match(invite, /else if \(session\) \{[^}]*const pending = takePendingJoin\(\);\s*if \(pending && pending\.code === code && pending\.lobby\) void joinLobbyOnce\(\);\s*else onNotFriend\(\);\s*\} else setLobbyNeedsSignIn\(true\);/);
  assert.match(invite, /setPendingJoin\(\{ code, teamName: '', \.\.\.\(asked \? \{ lobby: true \} : \{\}\) \}\);\s*onSignIn\?\.\(\);/);
  assert.match(src('../screens/FriendInviteScreen.tsx'), /onSignIn=/);
});
