import { beforeEach, describe, expect, it } from "vitest";

import { resetAccountCaches } from "./accountCaches";
import { chatWasRead, friendsCountState, loadFriendsCount, publishChatUnread, publishFriendsBadge, resetFriendsCountStore, subscribeFriendsCount } from "./friendsCountStore";

const ok = (over: object = {}) => ({ ok: true, reason: "", count: 3, chat_unread: 1, total: 4, ...over });
const status = (code: number) => Object.assign(new Error("x"), { status: code });

describe("the shared friend count", () => {
  beforeEach(() => resetFriendsCountStore());

  it("tells a switched off friends feature from a failed read", async () => {
    await loadFriendsCount(() => Promise.reject(status(500)));
    expect(friendsCountState().status).toBe("failed");
    resetFriendsCountStore();
    await loadFriendsCount(() => Promise.reject(new Error("offline")));
    expect(friendsCountState().status).toBe("failed");
    resetFriendsCountStore();
    await loadFriendsCount(() => Promise.reject(status(404)));
    expect(friendsCountState().status).toBe("off");
    resetFriendsCountStore();
    await loadFriendsCount(() => Promise.resolve({ ok: false, reason: "friends_unavailable" }));
    expect(friendsCountState().status).toBe("off");
  });

  it("the friends list and the chat list move the number the header shows", async () => {
    await loadFriendsCount(() => Promise.resolve(ok()));
    let heard = 0;
    subscribeFriendsCount(() => { heard += 1; });
    publishFriendsBadge(1);
    expect(friendsCountState()).toMatchObject({ count: 1, total: 2 });
    publishChatUnread(0);
    expect(friendsCountState()).toMatchObject({ chatUnread: 0, total: 1 });
    expect(heard).toBe(2);
  });

  it("an answer still on its way for the old account never lands after the switch", async () => {
    let answer: (v: unknown) => void = () => undefined;
    const pending = loadFriendsCount(() => new Promise((r) => { answer = r; }) as never);
    resetAccountCaches();
    answer(ok());
    await pending;
    expect(friendsCountState().status).toBe("pending");
  });

  it("is emptied when the account changes", async () => {
    await loadFriendsCount(() => Promise.resolve(ok()));
    resetAccountCaches();
    expect(friendsCountState().status).toBe("pending");
  });

  it("reading a chat asks for the number again, only while the icon counts unread messages", async () => {
    let calls = 0;
    const read = () => { calls += 1; return Promise.resolve(ok({ chat_unread: 0, total: 3 })); };
    chatWasRead(read);
    expect(calls).toBe(0); // nothing on the icon yet
    await loadFriendsCount(() => Promise.resolve(ok()));
    chatWasRead(read); // moments after another read: it still gets its own fresh answer
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    expect(friendsCountState()).toMatchObject({ chatUnread: 0, total: 3 });
    chatWasRead(read);
    expect(calls).toBe(1);
  });
});
