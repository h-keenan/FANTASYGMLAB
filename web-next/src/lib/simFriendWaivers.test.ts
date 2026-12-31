// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  bidFrom, bidMax, bidStep, bidTooHigh, choiceLabel, claimSubtitle, claimsStanding, LOG_SHOWN, logBid, logDetail, logShown, nightDetail, nightTag, overCommitted,
  waiverBody, waiverDetail, waiverPillLabel, waiverStart, wireLine,
} from "./simFriendWaivers";
import { ruleLines, rulesBody } from "./simFriendRules";
import {
  FREE_AGENTS_BIDDING, FREE_AGENTS_DEFAULT, LINEUP_BIDDING, LINEUP_DEFAULT, LINEUP_ROLLING, LOBBY_WAIVER_AS_MEMBER, LOBBY_WAIVER_BIDDING, LOBBY_WAIVER_DEFAULT,
  LOBBY_WAIVER_ROLLING, WAIVER_BIDDING, WAIVER_DEFAULT, WAIVER_LOG_BIDDING, WAIVER_LOG_ROLLING, WIRE_BIDDING, WIRE_ROLLING,
} from "./simFriendWaiversFixtures";

const EQ = (a: unknown, b: unknown) => expect(a).toEqual(b);

describe("simFriendWaivers", () => {
  it("says the rule on the rules list for every mode, and nothing is added without a waiver block", () => {
    EQ(ruleLines(LOBBY_WAIVER_BIDDING.rules).at(-1), { key: "waiver", label: "Waiver rule", text: "Bidding (FAAB): a budget of 100 a season, the highest hidden bid wins" });
    EQ(ruleLines(LOBBY_WAIVER_ROLLING.rules).at(-1)?.text, "Rolling order: a team that wins a claim goes to the back");
    EQ(ruleLines(LOBBY_WAIVER_DEFAULT.rules).at(-1)?.text, "Worst record first");
    EQ(ruleLines(LOBBY_WAIVER_AS_MEMBER.rules).at(-1)?.text, "Bidding (FAAB): a budget of 100 a season, the highest hidden bid wins");
    EQ(ruleLines({ ...LOBBY_WAIVER_BIDDING.rules!, waiver: undefined }).some((l) => l.key === "waiver"), false);
  });

  it("sends only a waiver change, and a budget only with bidding", () => {
    const start = waiverStart(LOBBY_WAIVER_DEFAULT.rules);
    EQ(start, { mode: "worst", budget: 100 });
    EQ(waiverBody(WAIVER_DEFAULT, start), {});
    EQ(waiverBody(WAIVER_DEFAULT, { mode: "rolling", budget: 100 }), { waiver_mode: "rolling" });
    EQ(waiverBody(WAIVER_DEFAULT, { mode: "bidding", budget: 200 }), { waiver_mode: "bidding", waiver_budget: 200 });
    EQ(waiverBody(WAIVER_BIDDING, { mode: "bidding", budget: 100 }), {});
    EQ(waiverBody(WAIVER_BIDDING, { mode: "bidding", budget: 200 }), { waiver_budget: 200 });
    EQ(waiverBody(WAIVER_BIDDING, { mode: "worst", budget: 200 }), { waiver_mode: "worst" });
    EQ(waiverBody(undefined, { mode: "bidding", budget: 100 }), {});
    const rules = LOBBY_WAIVER_DEFAULT.rules!;
    EQ(rulesBody(rules, [], { playoff: 6, mode: "lot", order: [], waiver: { mode: "bidding", budget: 100 } }, false), { waiver_mode: "bidding", waiver_budget: 100 });
    EQ(rulesBody(rules, [], { playoff: 6, mode: "lot", order: [] }, false), {});
    EQ(waiverDetail(WAIVER_DEFAULT, "bidding"), "Every team has a season budget and puts a hidden bid on a claim. The highest bid wins and pays its bid.");
    EQ(waiverDetail(undefined, "bidding"), "");
    EQ((["worst", "rolling", "bidding"] as const).map(waiverPillLabel), ["Worst first", "Rolling", "Bidding (FAAB)"]);
  });

  it("reads the budget or the place as one short line with a word, no currency sign", () => {
    EQ(wireLine(WIRE_BIDDING), "Budget: 12 of 100 left");
    EQ(wireLine(WIRE_ROLLING), "3rd in the claim order");
    EQ(wireLine(null), "");
    EQ(wireLine({ mode: "rolling", place: 0, of: 8, text: "" }), "");
    EQ(bidMax(WIRE_BIDDING), 12);
    EQ(bidMax(WIRE_ROLLING), null);
    EQ(bidMax(undefined), null);
    expect(`${wireLine(WIRE_BIDDING)}${bidTooHigh(12)}`).not.toMatch(/[$€£]/);
  });

  it("holds a typed bid to a whole number from 0 to what is left and says why", () => {
    EQ(bidFrom("7", 12), { value: 7, text: "7", message: "" });
    EQ(bidFrom("0", 12), { value: 0, text: "0", message: "" });
    EQ(bidFrom("007", 12), { value: 7, text: "7", message: "" });
    EQ(bidFrom("", 12), { value: null, text: "", message: "" });
    EQ(bidFrom("13", 12), { value: 12, text: "12", message: "You have 12 left, so a bid can be 12 at most." });
    EQ(bidFrom("99999999999", 12).value, 12);
    EQ(bidFrom("1.5", 100), { value: 15, text: "15", message: "" });  // a point is not a digit: it is dropped, not rounded
    EQ(bidFrom("-3", 100).value, 3);
    EQ(bidFrom("ab", 12), { value: null, text: "", message: "Put in a whole number. 0 is allowed." });
    EQ(bidFrom("5", 0), { value: 0, text: "0", message: "You have 0 left, so a bid can be 0 at most." });
  });

  it("steps by five inside 0 and what is left", () => {
    EQ(bidStep(null, 1, 12), 5);
    EQ(bidStep(5, 1, 12), 10);
    EQ(bidStep(10, 1, 12), 12);
    EQ(bidStep(12, 1, 12), 12);
    EQ(bidStep(12, -1, 12), 10);
    EQ(bidStep(7, -1, 12), 5);
    EQ(bidStep(3, -1, 12), 0);
    EQ(bidStep(0, -1, 12), 0);
    EQ(bidStep(0, 1, 3), 3);
  });

  it("labels the claims first choice, second choice by the order they were added, only when there are several", () => {
    EQ([0, 1, 2, 5].map((i) => choiceLabel(i, 6)), ["First choice", "Second choice", "Third choice", "6th choice"]);
    EQ(choiceLabel(0, 1), "");
    const [a, b] = LINEUP_BIDDING.claims;
    EQ(claimSubtitle(a, 0, 2, LINEUP_BIDDING.wire), "First choice · Bid 9 · Drops Tad Wells");
    EQ(claimSubtitle(b, 1, 2, LINEUP_BIDDING.wire), "Second choice · Bid 4 · Nobody dropped");
    EQ(claimSubtitle(LINEUP_ROLLING.claims[0], 0, 2, LINEUP_ROLLING.wire), "First choice · Drops Tad Wells");
    EQ(claimSubtitle(LINEUP_DEFAULT.claims[0], 0, 2, LINEUP_DEFAULT.wire), "Drops Tad Wells");
    EQ(claimSubtitle(LINEUP_DEFAULT.claims[1], 1, 2, undefined), "Nobody dropped");
    EQ(claimsStanding(LINEUP_BIDDING.wire), "Budget: 12 of 100 left");
    EQ(claimsStanding(LINEUP_DEFAULT.wire), "");
  });

  it("warns when the pending bids add up to more than is left", () => {
    EQ(overCommitted(LINEUP_BIDDING.claims, WIRE_BIDDING), true);
    EQ(overCommitted([{ bid: 5 }, { bid: 7 }], WIRE_BIDDING), false);
    EQ(overCommitted(LINEUP_ROLLING.claims, WIRE_ROLLING), false);
    EQ(overCommitted(LINEUP_BIDDING.claims, undefined), false);
  });

  it("writes the winning bids and your own results in words", () => {
    const [first, second] = WAIVER_LOG_BIDDING.items;
    EQ([logDetail(first), logBid(first)], ["Sunday Crew · Week 8", "Bid 31"]);
    EQ(logDetail(second), "Blitz Bros · Week 8 · Dropped Cal Dorn");
    EQ(logBid(WAIVER_LOG_BIDDING.items[2]), "Bid 0");
    EQ(logBid(WAIVER_LOG_ROLLING.items[0]), "");
    const [won, lost] = WAIVER_LOG_BIDDING.last_night.claims;
    EQ([nightTag(won), nightDetail(won), nightTag(lost), nightDetail(lost)], ["Won", "Bid 31", "Lost", "Another team got him first · Bid 6"]);
    EQ(nightDetail(WAIVER_LOG_ROLLING.last_night.claims[0]), "");
    const many = Array.from({ length: LOG_SHOWN + 3 }, (_, i) => i);
    EQ(logShown(many, false), { shown: many.slice(0, LOG_SHOWN), hidden: 3 });
    EQ(logShown(many, true), { shown: many, hidden: 0 });
  });

  it("keeps every word plain: no dashes, no host, no retry, no currency", () => {
    const text = JSON.stringify([LOBBY_WAIVER_BIDDING.rules, WAIVER_LOG_BIDDING, FREE_AGENTS_BIDDING.wire, FREE_AGENTS_DEFAULT.wire]);
    expect(text).not.toMatch(new RegExp("[" + String.fromCharCode(0x2014, 0x2013) + "]|\\bhost\\b|Retry", "i"));
  });
});
