import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { FRIEND_CREATE_APP_URL, isFriendCreateUrl, joinCodeFromUrl, friendNormalizeCode } from './friendLeagues.ts';
import { leaguesEntryVisible } from './simLeagues.ts';

const src = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url).href), 'utf8') as string;

test('the how to play step is offered only on the clean Fantasy Sim lobby answer; off, failed and unknown are the practice card', () => {
  assert.equal(leaguesEntryVisible({ ok: true }), true);
  assert.equal(leaguesEntryVisible({ ok: false, reason: 'sim_storage_unavailable' }), false);
  assert.equal(leaguesEntryVisible(null), false);
  const hook = src('../components/friends/useFriendLeaguesOn.ts');
  assert.match(hook, /api\.getSimLobbyOptions\(\)/);
  assert.match(hook, /leaguesEntryVisible\(res\) \? 'on' : 'off'/);
  assert.match(hook, /\.catch\(\(\) => !cancelled && setState\(\{ status: 'off' \}\)\)/);
  assert.doesNotMatch(hook, /getFriendOptions/);
});

test('the practice card is never swapped under a person: the step keeps what it showed on entry', () => {
  const screen = src('../screens/OnboardingScreen.tsx');
  assert.match(screen, /useFriendLeaguesOn\(!isReplay && currentKey !== 'welcome'\)/);
  assert.match(screen, /if \(modeAtEntry\.key !== currentKey\) setModeAtEntry\(\{ key: currentKey, on: friendsOn \}\)/);
  assert.match(screen, /const modeCard = !isReplay && currentKey === 'practice' && \(modeAtEntry\.key === currentKey \? modeAtEntry\.on : friendsOn\)/);
  assert.doesNotMatch(screen, /useFriendOptions/);
});

test('Start opens the real create screen and Join goes to the real invite', () => {
  const screen = src('../screens/OnboardingScreen.tsx');
  assert.match(screen, /onStartLeague=\{\(\) => finishAndOpen\(FRIEND_CREATE_APP_URL\)\}/);
  assert.match(screen, /onJoinCode=\{\(code\) => finishAndOpen\(`fantasygmlab:\/\/join\/\$\{code\}`\)\}/);
  assert.equal(isFriendCreateUrl(FRIEND_CREATE_APP_URL), true);
  assert.equal(joinCodeFromUrl(`fantasygmlab://join/${friendNormalizeCode('k7m-2qx')}`), 'K7M2QX');
  // The link handler (old and new links alike) opens SimLobbyCreate, once there is a session (it waits through sign-in); no old friends create screen is left.
  const nav = src('../navigation/RootNavigator.tsx');
  assert.match(nav, /pendingFriend\.kind === 'create' && !session\) return;/);
  assert.match(nav, /else navigationRef\.navigate\('SimLobbyCreate'\);/);
  assert.doesNotMatch(nav, /FriendLeagueCreate|FriendLeagueInvite/);
});
