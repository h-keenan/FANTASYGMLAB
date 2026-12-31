// @vitest-environment node
import assert from "node:assert/strict";
import { it } from "vitest";

import { friendsEmpty, friendsPage, FRIENDS_SUGGESTIONS } from "./simFriendsFixtures.ts";
import { createFriendsStore, type FriendsCalls } from "./simFriendsStore.ts";

const ok = { ok: true, reason: "" };
function calls(over: Partial<FriendsCalls> = {}): FriendsCalls & { log: string[] } {
  const log: string[] = [];
  const base: FriendsCalls = {
    page: async () => friendsPage(),
    suggestions: async () => ({ ...ok, suggestions: FRIENDS_SUGGESTIONS }),
    find: async (u) => ({ ...ok, person: { username: u, crest_seed: `s-${u}`, state: "none" } }),
    send: async (u, id) => (log.push(`send:${u}:${id}`), { ...ok, state: "requested" }),
    accept: async (u) => (log.push(`accept:${u}`), { ...ok, state: "friends" }),
    decline: async (u) => (log.push(`decline:${u}`), ok),
    declineInvite: async (code) => (log.push(`decline-invite:${code}`), ok),
    cancel: async (u) => (log.push(`cancel:${u}`), ok),
    remove: async (u) => (log.push(`remove:${u}`), ok),
    block: async (u) => (log.push(`block:${u}`), ok),
    settings: async (a) => ({ ...ok, allow_requests: a }),
    resetLink: async () => ({ ...ok, link: { token: "n".repeat(32), path: `/friends/add/${"n".repeat(32)}` } }),
    hide: async () => ok,
    age: async () => ok,
  };
  return Object.assign({ ...base, ...over }, { log });
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const person = (username: string) => ({ username, crest_seed: `seed-${username}` });

it("loads the page and then the suggestions", async () => {
  const s = createFriendsStore(calls());
  assert.equal(s.getSnapshot().phase, "loading");
  await s.load();
  await tick();
  assert.equal(s.getSnapshot().phase, "ready");
  assert.equal(s.getSnapshot().data?.friends.items.length, 4);
  assert.equal(s.getSnapshot().suggestions.length, 2);
});

it("friends off (a 404 or friends_unavailable) is its own phase", async () => {
  const a = createFriendsStore(calls({ page: async () => ({ ok: false, reason: "friends_unavailable" }) }));
  await a.load();
  assert.equal(a.getSnapshot().phase, "off");
  const b = createFriendsStore(calls({ page: async () => { throw Object.assign(new Error("x"), { status: 404 }); } }));
  await b.load();
  assert.equal(b.getSnapshot().phase, "off");
});

it("the age question comes first, and answering it loads the page", async () => {
  let asked = true;
  const s = createFriendsStore(calls({ page: async () => (asked ? { ok: false, reason: "age_needed" } : friendsPage()), age: async () => ((asked = false), ok) }));
  await s.load();
  assert.equal(s.getSnapshot().phase, "age");
  assert.equal(await s.submitAge({ birth_month: 3, birth_year: 1990 }), true);
  assert.equal(s.getSnapshot().phase, "ready");
});

it("under 13 stops there", async () => {
  const s = createFriendsStore(calls({ page: async () => ({ ok: false, reason: "age_needed" }), age: async () => ({ ok: false, reason: "under_13" }) }));
  await s.load();
  await s.submitAge({ birth_month: 3, birth_year: 2020 });
  assert.equal(s.getSnapshot().phase, "under_13");
});

it("a failed first read is an error with a message; a failed re-read keeps the page", async () => {
  let n = 0;
  const s = createFriendsStore(calls({ page: async () => { n += 1; if (n === 1) throw Object.assign(new Error("x"), { status: 500, message: "Down." }); return friendsPage(); } }));
  await s.load();
  assert.equal(s.getSnapshot().phase, "error");
  await s.load();
  assert.equal(s.getSnapshot().phase, "ready");
  n = 0;
  const t = createFriendsStore(calls({ page: async () => { n += 1; if (n > 1) throw new Error("offline"); return friendsPage(); } }));
  await t.load();
  await t.load();
  assert.equal(t.getSnapshot().phase, "ready");
  assert.ok(t.getSnapshot().notice);
});

it("accepting moves the person to friends at once and goes back when it fails", async () => {
  const c = calls();
  const s = createFriendsStore(c);
  await s.load();
  assert.equal(await s.accept(person("copperkid")), true);
  assert.equal(s.getSnapshot().data?.requests_in.length, 0);
  assert.equal(s.getSnapshot().data?.friends.items[0]?.username, "copperkid");
  assert.equal(s.getSnapshot().data?.friends.total, 5);

  const bad = createFriendsStore(calls({ accept: async () => ({ ok: false, reason: "friends_full" }) }));
  await bad.load();
  assert.equal(await bad.accept(person("copperkid")), false);
  assert.equal(bad.getSnapshot().data?.requests_in.length, 1);
  assert.equal(bad.getSnapshot().data?.friends.total, 4);
  assert.match(bad.getSnapshot().notice, /full/i);
});

it("a network failure rolls back too", async () => {
  const s = createFriendsStore(calls({ decline: async () => { throw new Error("offline"); } }));
  await s.load();
  assert.equal(await s.decline(person("copperkid")), false);
  assert.equal(s.getSnapshot().data?.requests_in.length, 1);
  assert.ok(s.getSnapshot().notice);
});

it("decline, cancel, remove and block each leave the right lists", async () => {
  const c = calls();
  const s = createFriendsStore(c);
  await s.load();
  await s.decline(person("copperkid"));
  assert.equal(s.getSnapshot().data?.requests_in.length, 0);
  assert.equal(s.getSnapshot().data?.badge, 1);
  await s.cancel(person("brookline"));
  assert.equal(s.getSnapshot().data?.requests_out.length, 0);
  await s.remove(person("foxden"));
  assert.equal(s.getSnapshot().data?.friends.items.some((x) => x.username === "foxden"), false);
  assert.equal(s.getSnapshot().data?.friends.total, 3);
  await s.block(person("mooseline"));
  assert.equal(s.getSnapshot().data?.league_invites.length, 0);
  assert.deepEqual(c.log, ["decline:copperkid", "cancel:brookline", "remove:foxden", "block:mooseline"]);
});

it("declining a league invite drops it and one from the badge, tells nobody, and rolls back on failure", async () => {
  const c = calls();
  const s = createFriendsStore(c);
  await s.load();
  const invite = s.getSnapshot().data!.league_invites[0]!;
  const badge = s.getSnapshot().data!.badge;
  assert.equal(await s.declineInvite(invite), true);
  assert.equal(s.getSnapshot().data?.league_invites.length, 0);
  assert.equal(s.getSnapshot().data?.badge, badge - 1);
  assert.deepEqual(c.log, ["decline-invite:THU123"]);

  const bad = createFriendsStore(calls({ declineInvite: async () => { throw new Error("offline"); } }));
  await bad.load();
  assert.equal(await bad.declineInvite(bad.getSnapshot().data!.league_invites[0]!), false);
  assert.equal(bad.getSnapshot().data?.league_invites.length, 1);
});

it("a double tap sends once", async () => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => { release = r; });
  const c = calls({ accept: async (u) => { c.log.push(`accept:${u}`); await gate; return { ok: true, reason: "", state: "friends" }; } });
  const s = createFriendsStore(c);
  await s.load();
  const first = s.accept(person("copperkid"));
  const second = s.accept(person("copperkid"));
  assert.equal(await second, false);
  assert.deepEqual(s.getSnapshot().busy, ["accept:copperkid"]);
  release();
  assert.equal(await first, true);
  assert.deepEqual(c.log, ["accept:copperkid"]);
  assert.deepEqual(s.getSnapshot().busy, []);
});

it("asking sends one command id per intent and reuses it on a retry", async () => {
  let fail = true;
  const c = calls({ send: async (u, id) => { c.log.push(`send:${u}:${id}`); return fail ? { ok: false, reason: "rate_limited" } : { ok: true, reason: "", state: "requested" as const }; } });
  const s = createFriendsStore(c);
  await s.load();
  await s.find("@newkid");
  assert.equal(s.getSnapshot().find.status, "found");
  const found = s.getSnapshot().find.person!;
  assert.equal(await s.send(found), false);
  assert.equal(s.getSnapshot().find.person?.state, "none");
  assert.equal(s.getSnapshot().data?.requests_out.some((r) => r.username === "newkid"), false);
  fail = false;
  assert.equal(await s.send(found), true);
  assert.equal(s.getSnapshot().find.person?.state, "requested");
  assert.equal(s.getSnapshot().data?.requests_out.some((r) => r.username === "newkid"), true);
  const ids = c.log.map((l) => l.split(":")[2]);
  assert.equal(ids[0], ids[1]);
});

it("a request they had sent you makes you friends and reloads", async () => {
  let loads = 0;
  const s = createFriendsStore(calls({ page: async () => (loads++, friendsPage()), send: async () => ({ ok: true, reason: "", state: "friends" }) }));
  await s.load();
  await s.send(person("copperkid"));
  await tick();
  assert.equal(loads, 2);
});

it("find says the one answer for a name nobody can find", async () => {
  const s = createFriendsStore(calls({ find: async () => ({ ok: false, reason: "user_not_found", message: "We could not find that username." }) }));
  await s.load();
  await s.find("nobody");
  assert.equal(s.getSnapshot().find.status, "error");
  assert.equal(s.getSnapshot().find.message, "We could not find that username.");
  await s.find("   ");
  assert.equal(s.getSnapshot().find.status, "idle");
});

it("the allow switch is optimistic and goes back on failure", async () => {
  const s = createFriendsStore(calls({ settings: async () => ({ ok: false, reason: "x" }) }));
  await s.load();
  assert.equal(await s.setAllowRequests(false), false);
  assert.equal(s.getSnapshot().data?.allow_requests, true);
  const t = createFriendsStore(calls());
  await t.load();
  assert.equal(await t.setAllowRequests(false), true);
  assert.equal(t.getSnapshot().data?.allow_requests, false);
});

it("a new link replaces the old one only once it is made", async () => {
  const s = createFriendsStore(calls());
  await s.load();
  const old = s.getSnapshot().data!.link.token;
  await s.resetLink();
  assert.notEqual(s.getSnapshot().data!.link.token, old);
  const bad = createFriendsStore(calls({ resetLink: async () => ({ ok: false, reason: "x" }) }));
  await bad.load();
  await bad.resetLink();
  assert.equal(bad.getSnapshot().data!.link.token, old);
});

it("an empty page is still ready", async () => {
  const s = createFriendsStore(calls({ page: async () => friendsEmpty() }));
  await s.load();
  assert.equal(s.getSnapshot().phase, "ready");
  assert.equal(s.getSnapshot().data?.friends.items.length, 0);
});

it("show more adds the next page of friends under the first and drops repeats", async () => {
  const more = friendsPage({ friends: { items: [{ username: "foxden", crest_seed: "x" }, { username: "lateone", crest_seed: "y" }], total: 5, page: 2, page_size: 4, has_more: false, max: 200 } });
  const seen: number[] = [];
  const s = createFriendsStore(calls({ page: async (n) => (seen.push(n), n === 1 ? friendsPage({ friends: { ...friendsPage().friends!, has_more: true, page_size: 4 } }) : more) }));
  await s.load();
  assert.equal(await s.loadMore(), true);
  assert.deepEqual(seen, [1, 2]);
  assert.equal(s.getSnapshot().data?.friends.items.length, 5);
  assert.equal(s.getSnapshot().data?.friends.has_more, false);
  assert.equal(await s.loadMore(), false);
});
