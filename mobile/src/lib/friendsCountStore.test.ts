import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

import { resetAccountCaches } from './accountCaches.ts';
import { friendsCountState, loadFriendsCount, publishChatUnread, publishFriendsBadge, resetFriendsCountStore, subscribeFriendsCount } from './friendsCountStore.ts';
import { homeOffers, publishHomeOffers } from './simSignals.ts';
import { saveSimSetupDraft, takeSimSetupDraft } from './simSetupDraft.ts';
import { simNoticeStore } from './simMoments.ts';

const ok = (over: object = {}) => ({ ok: true, reason: '', count: 3, chat_unread: 1, total: 4, ...over });
const status = (code: number) => Object.assign(new Error('x'), { status: code });

beforeEach(() => resetFriendsCountStore());

test('a switched off friends feature is not a failed read', async () => {
  await loadFriendsCount(() => Promise.reject(status(500)));
  assert.equal(friendsCountState().status, 'failed');
  resetFriendsCountStore();
  await loadFriendsCount(() => Promise.reject(new Error('offline')));
  assert.equal(friendsCountState().status, 'failed');
  resetFriendsCountStore();
  await loadFriendsCount(() => Promise.reject(status(404)));
  assert.equal(friendsCountState().status, 'off');
  resetFriendsCountStore();
  await loadFriendsCount(() => Promise.resolve({ ok: false, reason: 'friends_unavailable' }));
  assert.equal(friendsCountState().status, 'off');
});

test('the friends list and the chat list move the number the header shows', async () => {
  await loadFriendsCount(() => Promise.resolve(ok()));
  let heard = 0;
  subscribeFriendsCount(() => {
    heard += 1;
  });
  publishFriendsBadge(1);
  assert.equal(friendsCountState().count, 1);
  assert.equal(friendsCountState().total, 2);
  publishChatUnread(0);
  assert.equal(friendsCountState().total, 1);
  assert.equal(heard, 2);
});

test('an answer on its way for the old account never lands after the switch', async () => {
  let answer: (v: unknown) => void = () => undefined;
  const pending = loadFriendsCount(() => new Promise((r) => { answer = r; }) as never);
  resetAccountCaches();
  answer(ok());
  await pending;
  assert.equal(friendsCountState().status, 'pending');
});

test('the count, the Sim signals, a held setup and the banner queue are emptied for the next account', async () => {
  await loadFriendsCount(() => Promise.resolve(ok()));
  publishHomeOffers({ L1: 1 });
  saveSimSetupDraft({ a: 1 });
  simNoticeStore.push({ title: 'Claim won', line: 'x' } as never);
  resetAccountCaches();
  assert.equal(friendsCountState().status, 'pending');
  assert.deepEqual(homeOffers(), {});
  assert.equal(takeSimSetupDraft(), null);
  assert.deepEqual(simNoticeStore.get(), []);
});
