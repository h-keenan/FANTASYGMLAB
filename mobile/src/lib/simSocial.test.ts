import assert from "node:assert/strict";
import { test as it } from "node:test";

import {
  NO_SOCIAL_COUNTS,
  chatRowLine,
  chatTimeLabel,
  chatUnreadLabel,
  personActions,
  personFacts,
  personMoreKeys,
  personRelationLine,
  socialBadgeLabel,
  socialCountsFrom,
  socialTabFrom,
  socialTabPath,
  socialTabs,
  socialTabText,
  type PersonCardData,
} from "./simSocial.ts";

const card = (over: Partial<PersonCardData> = {}): PersonCardData => ({ username: "foxden", crest_seed: "x", state: "friends", facts: { leagues_together: 2, seasons_played: 4 }, rank: "Gold I", public_id: "pub1", trade_leagues: [{ id: "L1", name: "Sunday Crew" }], ...over });

it("adds requests, invites and unread chat into one total, an older server meaning no chat", () => {
  assert.equal(socialCountsFrom({ count: 2, requests: 1, league_invites: 1, chat_unread: 3, total: 5 }).total, 5);
  assert.equal(socialCountsFrom({ count: 2, requests: 1, league_invites: 1 }).total, 2);
  assert.deepEqual(socialCountsFrom(null), NO_SOCIAL_COUNTS);
  assert.deepEqual([socialBadgeLabel(0), socialBadgeLabel(4), socialBadgeLabel(12)], ["", "4", "9+"]);
  assert.deepEqual([chatUnreadLabel(0), chatUnreadLabel(7), chatUnreadLabel(120)], ["", "7", "99+"]);
});

it("has three tabs with counts, or Community alone when friends is off, and reads ?tab=", () => {
  const tabs = socialTabs(true, { ...NO_SOCIAL_COUNTS, count: 2, chat_unread: 3 });
  assert.deepEqual(tabs.map(socialTabText), ["Friends 2", "Chats 3", "Community"]);
  assert.deepEqual(socialTabs(false, NO_SOCIAL_COUNTS).map((t) => t.key), ["community"]);
  assert.deepEqual([socialTabFrom("chats", true), socialTabFrom("nope", true), socialTabFrom("chats", false), socialTabFrom(null, false)], ["chats", "friends", "community", "community"]);
  assert.deepEqual([socialTabPath("friends"), socialTabPath("chats"), socialTabPath("community")], ["/friends", "/friends?tab=chats", "/friends?tab=community"]);
});

it("shows no message text before the chat terms", () => {
  assert.ok(!chatRowLine({ last: "foxden: hi" }, true).includes("foxden"));
  assert.equal(chatRowLine({ last: "foxden: hi" }, false), "foxden: hi");
  assert.equal(chatTimeLabel("nonsense", new Date(2027, 2, 10, 15, 0)), "");
});

it("builds the person card from what the server sent", () => {
  assert.equal(personRelationLine(card()), "Friends, Gold I");
  assert.deepEqual(personFacts(card()).map((f) => [f.value, f.label]), [["2", "Leagues together"], ["4", "Seasons played"]]);
  assert.deepEqual(personActions(card()).map((a) => a.key), ["invite", "trade", "profile"]);
  assert.deepEqual(personActions(card({ trade_leagues: [], public_id: null })).map((a) => a.key), ["invite"]);
  assert.deepEqual(personActions(card({ state: "none", public_id: null })).map((a) => a.key), ["add"]);
  assert.deepEqual(personMoreKeys(card()), ["remove", "block", "report"]);
  assert.deepEqual(personMoreKeys(card({ state: "blocked" })), ["unblock", "report"]);
});
