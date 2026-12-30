// @vitest-environment node
import assert from "node:assert/strict";
import { describe, it } from "vitest";

import {
  asGauntlet,
  asNightBoard,
  asPast,
  canLeave,
  championText,
  cutAfter,
  cutLineText,
  enterGauntlet,
  fieldLine,
  finishDetail,
  finishTitle,
  headerCount,
  firstNightLine,
  gauntletCardView,
  gauntletDueAt,
  gauntletEyebrow,
  gauntletHeadline,
  gauntletMain,
  gauntletReasonMessage,
  gauntletUnavailable,
  lastCutLine,
  ladderPills,
  leaveGauntlet,
  leavePrompt,
  mergeNightRows,
  needsMoreLine,
  nextNightLine,
  nextNightPage,
  nightMixLine,
  nightRowAria,
  nightRowSubtitle,
  nightScoreText,
  nightStatusLine,
  parseNight,
  pastAria,
  pastFieldLine,
  pastYouLine,
  pinnedNightMe,
  placeAgainstLine,
  poolChipLines,
  poolTonightTitle,
  putOffText,
  signupTimeLines,
  stillInLine,
  tonightNumber,
  waitingKind,
  youLine,
  type Gauntlet,
  type GauntletStateResponse,
} from "./simGauntlet.ts";
import {
  GAUNTLET_NOW as NOW,
  gauntletEnterClosed,
  gauntletEntered,
  gauntletFinished,
  gauntletFinishedNoPlay,
  gauntletFinishedOut,
  gauntletKnockout,
  gauntletKnockoutOut,
  gauntletLeaveBusy,
  gauntletLeft,
  gauntletLeftAfter,
  gauntletLeftBefore,
  gauntletNone,
  gauntletPoolStage,
  gauntletPoolStageMixed,
  gauntletPoolStageWatching,
  gauntletPutOff,
  gauntletResults,
  gauntletSignup,
  gauntletSignupEntered,
  gauntletSignupShort,
  gauntletTablesMissing,
  gauntletWaitingDraw,
  gauntletWaitingPools,
  nightBoardFinal,
  nightBoardPageOne,
  nightBoardPageTwo,
  nightBoardProvisional,
  nightRow,
  poolHomeComplete,
  poolHomeKnockout,
  poolHomeRegular,
} from "./simGauntletFixtures.ts";
import { leaguesUnavailable, phaseLabel, standingsNote, tonightText } from "./simLeagues.ts";

const must = (res: GauntletStateResponse): Gauntlet => {
  const g = asGauntlet(res);
  if (!g) throw new Error("fixture is not a Gauntlet");
  return g;
};
const US = ["en-US", "America/New_York"] as const;

describe("reading the answer", () => {
  it("every stage fixture is a view", () => {
    for (const r of [gauntletNone, gauntletSignup, gauntletSignupEntered, gauntletSignupShort, gauntletWaitingDraw, gauntletWaitingPools, gauntletPoolStage, gauntletKnockout, gauntletFinished, gauntletPutOff, gauntletLeft]) {
      assert.ok(asGauntlet(r), String(r.state));
    }
  });

  it("an empty answer, a refusal and a broken stage are not a view (a failed read, never empty)", () => {
    assert.equal(asGauntlet({} as GauntletStateResponse), null);
    assert.equal(asGauntlet(null), null);
    assert.equal(asGauntlet({ ok: false, reason: "busy" }), null);
    assert.equal(asGauntlet({ ok: true, reason: "", state: "later" }), null);
    assert.equal(asGauntlet({ ...gauntletPoolStage, times: undefined }), null);
    assert.equal(asGauntlet({ ...gauntletPoolStage, you: undefined }), null);
    assert.equal(asGauntlet({ ...gauntletPutOff, put_off: undefined }), null);
  });

  it("the unavailable answer hides the feature, and the league loader treats it the same way", () => {
    assert.equal(gauntletUnavailable(gauntletTablesMissing), true);
    assert.equal(leaguesUnavailable(gauntletTablesMissing), true);
    assert.equal(gauntletUnavailable({ ok: false, reason: "busy" }), false);
    assert.equal(gauntletUnavailable({} as never), false);
  });

  it("reason messages are plain, with the server's words as the fallback", () => {
    assert.equal(gauntletReasonMessage("starting_now"), "The Gauntlet is about to start. Try again in a minute.");
    assert.equal(gauntletReasonMessage("odd", "Written for people."), "Written for people.");
    assert.equal(gauntletReasonMessage("odd", "Request failed (500)"), "Could not load The Gauntlet. Try again.");
  });

  it("reads again at the next moment the stage can change", () => {
    assert.equal(gauntletDueAt(gauntletSignup, NOW), "2027-01-06T23:00:00Z");
    assert.equal(gauntletDueAt(gauntletKnockout, Date.parse("2027-01-22T05:00:00Z")), "2027-01-23T01:00:00Z");
    assert.equal(gauntletDueAt(gauntletNone, NOW), null);
    assert.equal(gauntletDueAt(gauntletFinished, Date.parse("2027-02-01T00:00:00Z")), null);
  });
});

describe("the counts always keep AI GMs apart from people", () => {
  it("says people and AI GMs in one line", () => {
    assert.equal(fieldLine(gauntletPoolStageMixed.field), "1,000 teams: 640 people, 360 AI GMs");
    assert.equal(fieldLine(gauntletPoolStage.field), "1,000 teams, all people");
    assert.equal(fieldLine(gauntletSignup.field), "About 420 teams: 412 people, 8 AI GMs");
    assert.equal(fieldLine(gauntletSignupShort.field), "12 people entered");
    assert.equal(fieldLine(null), "");
  });

  it("who is still in", () => {
    assert.equal(stillInLine(gauntletKnockout.field), "50 teams still in: 41 people, 9 AI GMs");
    assert.equal(stillInLine(gauntletSignupShort.field), "");
  });

  it("the ladder is the picture: 1,000, 200, 50, 10, 1 with the current step marked", () => {
    const pills = ladderPills(must(gauntletPoolStage).ladder);
    assert.deepEqual(pills.map((p) => p.count), ["1,000", "200", "50", "10", "1"]);
    assert.deepEqual(pills.map((p) => p.label), ["Pools", "Night 1", "Night 2", "Night 3", "Champion"]);
    assert.deepEqual(pills.map((p) => p.status), ["current", "upcoming", "upcoming", "upcoming", "upcoming"]);
    assert.match(pills[0].aria, /Pools, 1,000 teams, now/);
    const mixed = ladderPills(must(gauntletPoolStageMixed).ladder);
    assert.match(mixed[0].aria, /640 people, 360 AI GMs/);
  });
});

describe("headlines", () => {
  it("pool stage: 1,000 entered, 200 go on (all people); teams when AI GMs are in the field", () => {
    assert.equal(gauntletHeadline(must(gauntletPoolStage)), "1,000 entered, 200 go on");
    assert.equal(gauntletHeadline(must(gauntletPoolStageMixed)), "1,000 teams, 200 go on");
  });

  it("each other stage has its own", () => {
    assert.equal(gauntletHeadline(must(gauntletSignup)), "412 people entered");
    assert.equal(gauntletHeadline(must(gauntletWaitingDraw)), "Waiting for the draw");
    assert.equal(gauntletHeadline(must(gauntletWaitingPools)), "The pools are set");
    assert.equal(gauntletHeadline(must(gauntletKnockout)), "50 teams, 10 go on");
    assert.equal(gauntletHeadline(must(gauntletFinished)), "Champion: Lakeside Lumberjacks");
    assert.equal(gauntletHeadline(must(gauntletPutOff)), "Put off this season");
  });

  it("the small line over it", () => {
    assert.equal(gauntletEyebrow(must(gauntletPoolStage)), "Day 10 of 14 · Free");
    assert.equal(gauntletEyebrow(must(gauntletKnockout)), "Knockout night 2 · Free");
    assert.equal(gauntletEyebrow(must(gauntletSignup)), "Sign-up open · Free");
  });
});

describe("times are the reader's own", () => {
  it("sign-up closes and pools start, in their zone", () => {
    const lines = signupTimeLines(gauntletSignup.times!, NOW, ...US);
    assert.equal(lines[0], "Sign-up closes Wed, Jan 6 at 6:00 PM EST.");
    assert.equal(lines[1], "Pools start Wed, Jan 6 at 8:00 PM EST.");
    const tokyo = signupTimeLines(gauntletSignup.times!, NOW, "en-US", "Asia/Tokyo");
    assert.equal(tokyo[0], "Sign-up closes Thu, Jan 7 at 8:00 AM GMT+9.");
  });

  it("once it has closed it says so", () => {
    assert.equal(signupTimeLines(gauntletSignup.times!, Date.parse("2027-01-06T23:30:00Z"), ...US)[0], "Sign-up has closed.");
  });

  it("first night and the next cut", () => {
    assert.equal(firstNightLine(gauntletWaitingPools.times!, ...US), "First night Thu, Jan 7 at 8:00 PM EST.");
    assert.equal(nextNightLine(gauntletKnockout.next_night, ...US), "Knockout night 2 · Fri, Jan 22 at 8:00 PM EST");
    assert.equal(nextNightLine(undefined), "");
  });
});

describe("what each stage offers", () => {
  it("one main button at most, and the right one", () => {
    assert.equal(gauntletMain(must(gauntletSignup)), "enter");
    assert.equal(gauntletMain(must(gauntletSignupEntered)), "none");
    assert.equal(gauntletMain(must(gauntletWaitingDraw)), "none");
    assert.equal(gauntletMain(must(gauntletWaitingPools)), "pool");
    assert.equal(gauntletMain(must(gauntletPoolStage)), "lineup");
    assert.equal(gauntletMain(must(gauntletPoolStageWatching)), "none");
    assert.equal(gauntletMain(must(gauntletLeft)), "none");
    assert.equal(gauntletMain(must(gauntletKnockout)), "lineup");
    assert.equal(gauntletMain(must(gauntletKnockoutOut)), "none");
    assert.equal(gauntletMain(must(gauntletFinished)), "none");
    assert.equal(gauntletMain(must(gauntletPutOff)), "none");
  });

  it("leaving is offered only while you are in and it is not over", () => {
    assert.equal(canLeave(must(gauntletSignupEntered)), true);
    assert.equal(canLeave(must(gauntletSignup)), false);
    assert.equal(canLeave(must(gauntletPoolStage)), true);
    assert.equal(canLeave(must(gauntletKnockout)), true);
    assert.equal(canLeave(must(gauntletKnockoutOut)), false);
    assert.equal(canLeave(must(gauntletLeft)), false);
    assert.equal(canLeave(must(gauntletFinished)), false);
    assert.equal(canLeave(must(gauntletPutOff)), false);
  });

  it("the confirm says an AI GM takes the seat once the pools are drawn, and that the entry goes before that", () => {
    assert.match(leavePrompt(must(gauntletPoolStage)), /An AI GM takes your seat/);
    assert.match(leavePrompt(must(gauntletKnockout)), /An AI GM takes your seat/);
    assert.match(leavePrompt(must(gauntletWaitingPools)), /An AI GM takes your seat/);
    assert.match(leavePrompt(must(gauntletSignupEntered)), /Your entry is removed/);
    assert.match(leavePrompt(must(gauntletWaitingDraw)), /Your entry is removed/);
  });

  it("waiting is the draw, or the pools set and waiting for the start", () => {
    assert.equal(waitingKind(must(gauntletWaitingDraw)), "draw");
    assert.equal(waitingKind(must(gauntletWaitingPools)), "start");
    assert.equal(waitingKind(must(gauntletSignup)), null);
  });

  it("put off is plain and friendly", () => {
    const t = putOffText(gauntletPutOff.put_off!);
    assert.equal(t.title, "Put off this season");
    assert.match(t.body, /Only 12 people entered and 20 are needed/);
    assert.match(t.body, /nothing was lost/);
  });

  it("sign-up under the minimum says how many more", () => {
    assert.equal(needsMoreLine(must(gauntletSignupShort)), "20 people are needed to start. 8 more to go.");
    assert.equal(needsMoreLine(must(gauntletSignup)), "");
  });
});

describe("about you", () => {
  it("one sentence per stage", () => {
    assert.equal(youLine(must(gauntletSignupEntered)), "You are in as Pike Street Owls.");
    assert.equal(youLine(must(gauntletSignup)), "");
    assert.equal(youLine(must(gauntletWaitingPools)), "You are in Pool 12 as Pike Street Owls.");
    assert.equal(youLine(must(gauntletPoolStage)), "You are in Pool 37.");
    assert.equal(youLine(must(gauntletPoolStageWatching)), "You are not in a pool.");
    assert.equal(youLine(must(gauntletLeft)), "You left. An AI GM runs your team.");
    assert.equal(youLine(must(gauntletKnockout)), "You finished 2nd in Pool 37 and went on.");
  });

  it("finishes", () => {
    const champ = gauntletFinished.you!.finish!;
    assert.equal(finishTitle(champ), "You won The Gauntlet");
    assert.equal(finishDetail(champ), "1st of 10");
    const out = gauntletKnockoutOut.you!.finish!;
    assert.equal(finishTitle(out), "Out on knockout night 1");
    assert.equal(headerCount(must(gauntletFinished)), "");
    assert.equal(headerCount(must(gauntletKnockout)), "50 teams still in: 41 people, 9 AI GMs");
    assert.equal(finishDetail(out), "88th of 200");
    assert.equal(finishDetail({ finish: "pool", place: 5, of: 10, pool_no: 12 }), "5th of 10 in Pool 12");
    assert.equal(finishDetail({ finish: "pool", place: null, of: null, pool_no: 12 }), "");
  });

  it("the champion is never called a person unless the server said so", () => {
    assert.equal(championText({ name: "P9 T5", is_person: false }), "P9 T5 (AI GM)");
    assert.equal(championText({ name: "Harbor Foxes", is_person: true }), "Harbor Foxes");
    assert.equal(championText({ name: "Team 12", is_person: true, is_you: true }), "Team 12 (you)");
    assert.equal(championText(null), "");
  });
});

describe("knockout", () => {
  it("the night being played and the last cut", () => {
    assert.equal(tonightNumber(must(gauntletKnockout)), 2);
    assert.equal(tonightNumber(must(gauntletPoolStage)), null);
    assert.equal(lastCutLine(must(gauntletKnockout)), "Night 1 cut: 200 teams became 50");
    assert.equal(lastCutLine({ stage: "knockout", ladder: must(gauntletKnockout).ladder, next: { night: 1, label: "Knockout night 1", at: "" } }), "Pool stage cut: 1,000 teams became 200");
    assert.equal(lastCutLine(must(gauntletPoolStage)), null);
  });

  it("your place against the cut line", () => {
    assert.equal(placeAgainstLine(nightBoardProvisional.me, nightBoardProvisional), "You are 7th of 50. The top 10 go on. You are inside the line.");
    assert.equal(placeAgainstLine(nightBoardFinal.me, nightBoardFinal), "You are 14th of 50. The top 10 go on. You are 4 places outside the line.");
    assert.equal(placeAgainstLine({ rank: 3, score: null }, { field: 50, keep: 10, final: false }), "You are 3rd of 50. Your night has not been scored yet.");
    assert.equal(placeAgainstLine(null, {}), "");
  });
});

describe("the night board", () => {
  it("asks for the next page until the last", () => {
    assert.equal(nextNightPage(nightBoardPageOne), 2);
    assert.equal(nextNightPage(nightBoardPageTwo), 3);
    assert.equal(nextNightPage({ page: 3, page_size: 25, total: 60 }), null);
    assert.equal(nextNightPage({ page: 1, page_size: 25, total: 10 }), null);
  });

  it("merging a page twice never doubles a team", () => {
    const one = nightBoardPageOne.items!;
    const two = nightBoardPageTwo.items!;
    const merged = mergeNightRows(mergeNightRows(one, two), two);
    assert.equal(merged.length, 50);
    assert.equal(new Set(merged.map((r) => `${r.pool_no}-${r.team_id}`)).size, 50);
  });

  it("your row is pinned until its page has loaded", () => {
    const me = nightBoardPageOne.me!;
    assert.equal(pinnedNightMe(nightBoardPageOne.items!, me)?.rank, 37);
    assert.equal(pinnedNightMe(mergeNightRows(nightBoardPageOne.items!, nightBoardPageTwo.items!), me), null);
    assert.equal(pinnedNightMe(nightBoardPageOne.items!, null), null);
  });

  it("the cut line sits under the last team that goes on", () => {
    assert.equal(cutAfter({ rank: 10 }, 10), true);
    assert.equal(cutAfter({ rank: 9 }, 10), false);
    assert.equal(cutAfter({ rank: 10 }, undefined), false);
    assert.equal(cutLineText(nightBoardProvisional), "Top 10 go on");
    assert.equal(cutLineText(nightBoardFinal), "Top 10 go on · line 118.40");
  });

  it("scores and rows", () => {
    assert.equal(nightScoreText(149.9), "149.90");
    assert.equal(nightScoreText(null), "Waiting");
    assert.equal(nightRowSubtitle(nightRow(2, { is_person: true, pool_no: 4, pool_rank: 2 })), "Pool 4, 2nd in pool");
    assert.equal(nightRowSubtitle(nightRow(4, { is_person: false, pool_no: 7, pool_rank: 1 })), "AI GM · Pool 7, 1st in pool");
    assert.equal(nightRowSubtitle(nightRow(7, { is_you: true, pool_no: 37, pool_rank: 2 })), "You · Pool 37, 2nd in pool");
    assert.match(nightRowAria(nightRow(4, { is_person: false, score: null })), /\(AI GM\).*not scored yet/);
  });

  it("status lines", () => {
    assert.equal(nightStatusLine(nightBoardProvisional), "40 of 50 teams scored so far. The order can still change.");
    assert.equal(nightStatusLine(nightBoardFinal), "Final. The cut is made.");
    assert.equal(nightMixLine(nightBoardFinal), "41 people, 9 AI GMs");
    assert.equal(nightMixLine(nightBoardProvisional), "");
  });

  it("only a board with its rows is a board", () => {
    assert.ok(asNightBoard(nightBoardFinal));
    assert.equal(asNightBoard({} as never), null);
    assert.equal(asNightBoard({ ok: false, reason: "night_not_ready" }), null);
    assert.equal(parseNight("2"), 2);
    assert.equal(parseNight("4"), null);
    assert.equal(parseNight("x"), null);
    assert.equal(parseNight(undefined), null);
  });
});

describe("the card", () => {
  const card = (r: GauntletStateResponse) => gauntletCardView(must(r), NOW, ...US);

  it("sign-up: when it closes, and Enter or View your entry", () => {
    assert.equal(card(gauntletSignup).button, "Enter The Gauntlet");
    assert.equal(card(gauntletSignup).lines[0], "Sign-up closes Wed, Jan 6 at 6:00 PM EST.");
    assert.equal(card(gauntletSignupEntered).button, "View your entry");
  });

  it("each later stage", () => {
    assert.equal(card(gauntletNone).button, "See details");
    assert.equal(card(gauntletWaitingPools).button, "Open your pool");
    assert.equal(card(gauntletPoolStage).button, "Open your pool");
    assert.equal(card(gauntletPoolStageWatching).button, "Follow along");
    assert.equal(card(gauntletKnockout).button, "See tonight");
    assert.equal(card(gauntletKnockoutOut).button, "Follow along");
    assert.equal(card(gauntletFinished).button, "See your finish");
    assert.equal(card(gauntletFinishedNoPlay).button, "See the results");
    assert.equal(card(gauntletPutOff).button, "See details");
  });

  it("the picture's numbers", () => {
    const c = card(gauntletPoolStage);
    assert.equal(c.headline, "1,000 entered, 200 go on");
    assert.equal(c.tag, "Free");
    assert.ok(c.lines.includes("Top 2 of each pool go on. Then 3 knockout nights."));
  });

  it("never promises a badge or a card style", () => {
    for (const r of [gauntletSignup, gauntletPoolStage, gauntletKnockout, gauntletFinished, gauntletFinishedOut, gauntletPutOff]) {
      const c = card(r);
      assert.doesNotMatch([c.headline, ...c.lines, c.button].join(" "), /badge|card style|prize/i);
    }
  });
});

describe("a pool's league page", () => {
  it("regular nights count to 14, knockout weeks are knockout nights", () => {
    assert.deepEqual(poolChipLines(poolHomeRegular), ["Night 10 of 14", "2nd in pool, 7-3"]);
    assert.equal(poolTonightTitle(poolHomeRegular), "Tonight, night 10");
    assert.deepEqual(poolChipLines(poolHomeKnockout), ["Knockout night 1", "2nd in pool, 7-3"]);
    assert.equal(poolTonightTitle(poolHomeKnockout), "Tonight, knockout night 1");
    assert.equal(poolChipLines(poolHomeComplete)[0], "Pool closed");
  });

  it("the table says who advances, and the knockout phase has words", () => {
    assert.equal(standingsNote(poolHomeRegular), "Top 2 advance");
    assert.equal(standingsNote(poolHomeKnockout), "Top 2 advance");
    assert.equal(phaseLabel("knockout"), "Knockout nights");
    assert.equal(tonightText(poolHomeKnockout.tonight).title, "Knockout night");
  });
});

describe("enter and leave", () => {
  it("enter sends a clean name and answers entered", async () => {
    let sent = "";
    const out = await enterGauntlet({ teamName: "  Pike   Street Owls ", enter: async (n) => ((sent = n), gauntletEntered) });
    assert.equal(sent, "Pike Street Owls");
    assert.deepEqual(out, { kind: "entered", teamName: "Pike Street Owls" });
  });

  it("a closed sign-up says so and asks for a fresh read", async () => {
    const out = await enterGauntlet({ teamName: "", enter: async () => gauntletEnterClosed });
    assert.deepEqual(out, { kind: "error", message: "Sign-up for The Gauntlet has closed.", reload: true });
  });

  it("a name that is not allowed shows the server's words, and a 404 hides the feature", async () => {
    const bad = await enterGauntlet({ teamName: "x", enter: async () => Promise.reject(Object.assign(new Error("That team name is not allowed."), { status: 422 })) });
    assert.deepEqual(bad, { kind: "error", message: "That team name is not allowed.", reload: false });
    const off = await enterGauntlet({ teamName: "x", enter: async () => Promise.reject(Object.assign(new Error("Not found"), { status: 404 })) });
    assert.deepEqual(off, { kind: "off" });
  });

  it("an empty answer is an error, never a success", async () => {
    const out = await enterGauntlet({ teamName: "", enter: async () => ({}) as never });
    assert.equal(out.kind, "error");
    const left = await leaveGauntlet({ leave: async () => ({}) as never });
    assert.equal(left.kind, "error");
  });

  it("leave before and after the draw; the last minute asks to try again", async () => {
    assert.deepEqual(await leaveGauntlet({ leave: async () => gauntletLeftBefore }), { kind: "left", changed: true });
    assert.deepEqual(await leaveGauntlet({ leave: async () => gauntletLeftAfter }), { kind: "left", changed: true });
    assert.deepEqual(await leaveGauntlet({ leave: async () => gauntletLeaveBusy }), { kind: "error", message: "The Gauntlet is about to start. Try again in a minute." });
    assert.deepEqual(await leaveGauntlet({ leave: async () => Promise.reject(Object.assign(new Error("Not found"), { status: 404 })) }), { kind: "off" });
  });
});

describe("past Gauntlets", () => {
  it("lines for the field, the date and your finish", () => {
    const [a, b, c] = asPast(gauntletResults)!;
    assert.equal(pastFieldLine(a), "1,000 teams: 640 people, 360 AI GMs");
    assert.equal(pastYouLine(a), "Final 10, 3rd of 10");
    assert.equal(pastYouLine(b), "You won The Gauntlet, 1st of 10");
    assert.equal(pastYouLine(c), "You did not play");
    assert.match(pastAria(c), /Champion P9 T5 \(AI GM\)/);
    assert.equal(asPast({} as never), null);
  });
});

describe("words stay plain", () => {
  it("no em dash and no Retry anywhere in the lines", () => {
    const text = JSON.stringify([gauntletCardView(must(gauntletPoolStage), NOW, ...US), putOffText({ needed: 20, entered: 12 }), leavePrompt(must(gauntletPoolStage))]);
    assert.doesNotMatch(text, /—|Retry/);
  });

  it("a finished Gauntlet where you did not make the final", () => {
    assert.equal(finishTitle(gauntletFinishedOut.you!.finish!), "Final 10");
  });
});
