import { describe, expect, it } from "vitest";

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
} from "./simSocial";

const card = (over: Partial<PersonCardData> = {}): PersonCardData => ({ username: "foxden", crest_seed: "x", state: "friends", facts: { leagues_together: 2, seasons_played: 4 }, rank: "Gold I", public_id: "pub1", trade_leagues: [{ id: "L1", name: "Sunday Crew" }], ...over });

describe("the Social counts and tabs", () => {
  it("adds requests, invites and unread chat into one total, with an older server meaning no chat", () => {
    expect(socialCountsFrom({ count: 2, requests: 1, league_invites: 1, chat_unread: 3, total: 5 }).total).toBe(5);
    expect(socialCountsFrom({ count: 2, requests: 1, league_invites: 1 }).total).toBe(2);
    expect(socialCountsFrom(null)).toEqual(NO_SOCIAL_COUNTS);
    expect([socialBadgeLabel(0), socialBadgeLabel(4), socialBadgeLabel(12)]).toEqual(["", "4", "9+"]);
    expect([chatUnreadLabel(0), chatUnreadLabel(7), chatUnreadLabel(120)]).toEqual(["", "7", "99+"]);
  });
  it("has three tabs with counts, or Community alone when friends is off, and reads ?tab=", () => {
    const tabs = socialTabs(true, { ...NO_SOCIAL_COUNTS, count: 2, chat_unread: 3 });
    expect(tabs.map(socialTabText)).toEqual(["Friends 2", "Chats 3", "Community"]);
    expect(socialTabs(false, NO_SOCIAL_COUNTS).map((t) => t.key)).toEqual(["community"]);
    expect([socialTabFrom("chats", true), socialTabFrom("CHATS", true), socialTabFrom("nope", true), socialTabFrom("chats", false), socialTabFrom(null, false)]).toEqual(["chats", "chats", "friends", "community", "community"]);
    expect([socialTabPath("friends"), socialTabPath("chats"), socialTabPath("community")]).toEqual(["/friends", "/friends?tab=chats", "/friends?tab=community"]);
  });
});

describe("the Chats rows", () => {
  it("shows no text before the terms and a plain line with no messages", () => {
    expect(chatRowLine({ last: "foxden: hi" }, true)).not.toContain("foxden");
    expect(chatRowLine({ last: "foxden: hi" }, false)).toBe("foxden: hi");
    expect(chatRowLine({ last: null }, false)).toBe("No messages yet");
  });
  it("reads the clock today, the weekday this week and the date after", () => {
    const now = new Date(2027, 2, 10, 15, 0);
    expect(chatTimeLabel(new Date(2027, 2, 10, 9, 5).toISOString(), now)).toBe("9:05 AM");
    expect(chatTimeLabel(new Date(2027, 2, 8, 9, 5).toISOString(), now)).toBe("Mon");
    expect(chatTimeLabel(new Date(2027, 1, 1, 9, 5).toISOString(), now)).toBe("Feb 1");
    expect(chatTimeLabel("nonsense", now)).toBe("");
  });
});

describe("the person card", () => {
  it("shows the relation, the rank and only the facts the server sent", () => {
    expect(personRelationLine(card())).toBe("Friends, Gold I");
    expect(personFacts(card()).map((f) => [f.value, f.label])).toEqual([["2", "Leagues together"], ["4", "Seasons played"]]);
    expect(personFacts(card({ facts: { leagues_together: 0 } }))).toEqual([]);
  });
  it("offers invite, trade, profile and add by relation, and unblock lives in More", () => {
    expect(personActions(card()).map((a) => a.key)).toEqual(["invite", "trade", "profile"]);
    expect(personActions(card({ trade_leagues: [], public_id: null })).map((a) => a.key)).toEqual(["invite"]);
    expect(personActions(card({ state: "none", public_id: null })).map((a) => a.key)).toEqual(["add"]);
    expect(personActions(card({ state: "blocked" }))).toEqual([]);
    expect(personActions(card({ state: "you" }))).toEqual([]);
    expect(personMoreKeys(card())).toEqual(["remove", "block", "report"]);
    expect(personMoreKeys(card({ state: "blocked" }))).toEqual(["unblock", "report"]);
    expect(personMoreKeys(card({ state: "none" }))).toEqual(["block", "report"]);
    expect(personMoreKeys(card({ state: "you" }))).toEqual([]);
  });
});
