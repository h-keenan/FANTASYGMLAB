import { describe, expect, it } from "vitest";

import {
  CENTRE_EMPTY, CENTRE_CLOSED, CENTRE_FULL_ROSTER, CENTRE_NORMAL, CENTRE_NO_PARTNERS, CENTRE_OWN_TRADE, CENTRE_PARTNER_IS_COMMISSIONER, CENTRE_PAUSED, CENTRE_REVIEW_COMMISSIONER, CENTRE_REVIEW_MEMBER, CENTRE_WITH_PARTNER,
  COUNTERS_NORMAL, COUNTERS_QUIET, COUNTERS_REVIEW_COMMISSIONER, LEAGUE_RULES_WITH_TRADES, LOBBY_TRADES_AS_HOST, LOBBY_TRADES_AS_MEMBER,
  MY_PLAYERS, OFFER_INCOMING, OFFER_INCOMING_NEEDS_DROP, OFFER_OUTGOING, OFFER_OWN_TRADE, OFFER_WAITING, OFFER_WAITING_FOR_COMMISSIONER, OFFER_DECLINED, OFFER_EXPIRED, OFFER_DONE, THEIR_PLAYERS,
  RES_ACCEPTED, RES_ACCEPTED_REVIEW, RES_APPROVED, RES_CAP, RES_CLOSED, RES_DECLINED, RES_NOT_AVAILABLE, RES_OFFER_CLOSED, RES_OFFER_SENT, RES_PLAYERS_MOVED, RES_ROSTER_FULL, RES_ROSTER_FULL_KICKER, RES_SINGLETON, RES_VETOED, RES_WEEK_LOCKED, RES_WEEK_MISMATCH, RES_CANCELLED,
} from "./simFriendTradesFixtures";
import {
  EMPTY_DRAFT, acceptBody, acceptLines, approveBody, atLimit, canMakeOffer, canReview, counterBody, counterDraft, deadlinePillLabel, dropPool, dropsDisabledReason, dropsLine, dropsNeeded, dropsReady,
  expiresLineFor, joinNames, leaguePlayerOf, noOfferLine, offerBody, offerLine, offerRowLine, offerSideLists, offerSides, offerSheetTitle, offerTag, offerTitle, pruneDraft, reviewLine, reviewNote, reviewPillLabel,
  sideTotalText, simpleBody, startStep, stepAfter, summaryLines, toggleDrop, togglePlayer, tradeIntent, tradeOutcome, tradeReasonMessage, tradeRoute, tradeRulesLine, tradeSections, tradesBlocked,
  TRADES_AI_TAG, aiAnswerLine, outgoingLine, queuedLines, tradeLedger, tradeLinkFrom, tradesPathWith,
  tradeRulesShown, tradesNoneLine, tradesClosedLine, tradesEmpty, tradesEntryBadge, tradesEntryLine, tradesEntryShown, tradesPath, tradesPausedLine,
} from "./simFriendTrades";
import { ruleLines, rulesBody } from "./simFriendRules";
import type { TradeDraft } from "./simFriendTrades";

const T = it;
const EQ = (a: unknown, b: unknown) => expect(a).toEqual(b);
const OK = (v: unknown, msg?: string) => expect(Boolean(v), msg).toBe(true);

describe("simFriendTrades", () => {
  const EN = "en-US";
  const NY = "America/New_York";

  T("the entry shows only when the server sent the block", () => {
    OK(tradesEntryShown(COUNTERS_NORMAL));
    OK(!tradesEntryShown(undefined));
    OK(!tradesEntryShown(null));
  });

  T("the entry line puts offers for you first, then the commissioner's queue, then your own", () => {
    EQ(tradesEntryLine(COUNTERS_NORMAL, false), "2 offers for you, 1 offer out");
    EQ(tradesEntryLine({ incoming: 1, outgoing: 2, waiting: 1 }, false), "1 offer for you, 1 waiting for the commissioner, 2 offers out");
    EQ(tradesEntryLine(COUNTERS_REVIEW_COMMISSIONER, true), "1 to review");
    EQ(tradesEntryLine(COUNTERS_QUIET, false), "Offer players to another manager. Deadline: after week 10");
    EQ(tradesEntryBadge(COUNTERS_NORMAL), "2");
    EQ(tradesEntryBadge(COUNTERS_QUIET), "");
    EQ(tradesPath("a b"), "/sim-leagues/a%20b/trades");
  });

  T("the page orders the sections and folds the last two", () => {
    const s = tradeSections({ ...CENTRE_NORMAL, waiting: [OFFER_WAITING] });
    EQ(s.map((x) => x.key), ["incoming", "waiting", "outgoing", "league", "recent"]);
    EQ(s.map((x) => x.collapsed), [false, false, false, true, true]);
    EQ(s[0].title, "Waiting for your answer");
    EQ(s[1].title, "Waiting for the commissioner");
    EQ(s[3].title, "League trades");
    EQ(s[4].title, "Your past offers");
  });

  T("the commissioner's queue is titled as a job for them", () => {
    EQ(tradeSections(CENTRE_REVIEW_COMMISSIONER)[0].title, "Waiting for you to review");
  });

  T("empty sections are left out", () => {
    EQ(tradeSections(CENTRE_EMPTY), []);
    OK(tradesEmpty(CENTRE_EMPTY));
    OK(!tradesEmpty(CENTRE_NORMAL));
  });

  T("closed trading is one plain line from the server, and a pause is one quiet line", () => {
    EQ(tradesClosedLine(CENTRE_CLOSED), "The trade deadline has passed.");
    EQ(tradesClosedLine(CENTRE_NORMAL), "");
    EQ(tradesPausedLine(CENTRE_PAUSED), "The league is paused. Offers stay open until games start again.");
    EQ(tradesPausedLine(CENTRE_NORMAL), "");
    EQ(tradesClosedLine({ ...CENTRE_CLOSED, closed_text: "" }), "The trade deadline has passed.");
  });

  T("making an offer needs an open league, a team and a manager to trade with", () => {
    OK(canMakeOffer(CENTRE_NORMAL));
    OK(!canMakeOffer(CENTRE_CLOSED));
    OK(!canMakeOffer(CENTRE_NO_PARTNERS));
    EQ(noOfferLine(CENTRE_NO_PARTNERS), "There is nobody to trade with yet. Trades are between managers, not AI GMs.");
    EQ(noOfferLine(CENTRE_CLOSED), "");
    EQ(noOfferLine({ ...CENTRE_NORMAL, you: { team_id: "", team_name: null, roster: null } }), "You need a team in this league to trade.");
  });

  T("an offer reads from the viewer's side", () => {
    const i = offerSides(OFFER_INCOMING);
    EQ(i.other.name, "Blitz Bros");
    EQ(i.send.map((p) => p.name), ["Dante Rook"]);
    EQ(i.get.map((p) => p.name), ["Silas Kane"]);
    const o = offerSides(OFFER_OUTGOING);
    EQ(o.other.name, "Hail Mary FC");
    EQ(o.send.map((p) => p.name), ["Cole Hanley"]);
    EQ(o.get.map((p) => p.name), ["Nate Quill"]);
    EQ(offerLine(OFFER_INCOMING), "You send Dante Rook. You get Silas Kane.");
    EQ(offerTitle(OFFER_INCOMING), "Blitz Bros");
    EQ(offerTitle(OFFER_WAITING), "Blitz Bros and Hail Mary FC");
    EQ(offerLine(OFFER_WAITING), "Blitz Bros sent Orrin Tate. Hail Mary FC sent Ramon Voss.");
  });

  T("a league trade lists each team's players under its name", () => {
    EQ(offerSideLists(OFFER_WAITING).map((s) => s.title), ["Blitz Bros sends", "Hail Mary FC sends"]);
    EQ(offerSideLists(OFFER_INCOMING).map((s) => s.title), ["You send", "You get"]);
    EQ(offerSheetTitle(OFFER_INCOMING), "Offer from Blitz Bros");
    EQ(offerSheetTitle(OFFER_OUTGOING), "Your offer to Hail Mary FC");
  });

  T("tags say what state an offer is in", () => {
    EQ(offerTag(OFFER_INCOMING), "Your answer");
    EQ(offerTag(OFFER_OUTGOING), "Sent");
    EQ(offerTag(OFFER_WAITING), "Waiting");
    EQ(offerTag(OFFER_DONE), "Done");
    EQ(offerTag(OFFER_DECLINED), "Declined");
    EQ(offerTag(OFFER_EXPIRED), "Ran out");
    EQ(offerTag({ ...OFFER_DECLINED, status: "vetoed" }), "Vetoed");
    EQ(offerTag({ ...OFFER_DECLINED, status: "cancelled" }), "Cancelled");
    EQ(offerTag({ ...OFFER_DECLINED, status: "void" }), "Off");
  });

  T("a waiting trade says when it goes through by itself, in the reader's time", () => {
    const line = reviewLine(OFFER_WAITING, false, EN, NY);
    OK(line.startsWith("Waiting for the commissioner."), line);
    OK(line.includes("9:00") && line.includes("EST"), line);
    OK(!line.includes("UTC"), line);
    EQ(reviewLine(OFFER_WAITING_FOR_COMMISSIONER, true, EN, NY).startsWith("Waiting for you to review."), true);
    OK(reviewLine({ ...OFFER_WAITING, review: { ...OFFER_WAITING.review!, paused: true } }, false, EN, NY).includes("The clock stops while the league is paused."));
    EQ(reviewLine({ ...OFFER_WAITING, review: { waiting: true, auto_at: null, paused: false, text: "" } }, false), "Waiting for the commissioner");
    EQ(reviewLine(OFFER_INCOMING, false), "");
  });

  T("a commissioner's own trade says nobody reviewed it", () => {
    EQ(reviewLine(OFFER_OWN_TRADE, true), "The commissioner is one of the two managers, so nobody reviews this trade.");
    OK(offerRowLine(OFFER_OWN_TRADE).endsWith("Nobody reviews this trade."));
  });

  T("a waiting row names the time it goes through by itself", () => {
    const line = offerRowLine(OFFER_WAITING, EN, NY);
    OK(line.includes("Goes through by itself"), line);
    OK(!line.includes("UTC"), line);
  });

  T("review notes depend on who the commissioner is", () => {
    EQ(reviewNote(CENTRE_NORMAL, "t2"), "");
    EQ(reviewNote(CENTRE_REVIEW_MEMBER, "t2"), "The commissioner looks at this trade first. If nobody answers, it goes through by itself after 24 hours.");
    EQ(reviewNote(CENTRE_REVIEW_COMMISSIONER, "t2"), "The commissioner is one of the two managers, so nobody reviews this trade.");
    EQ(reviewNote(CENTRE_PARTNER_IS_COMMISSIONER, "t2"), "The commissioner is one of the two managers, so nobody reviews this trade.");
    EQ(reviewNote(CENTRE_PARTNER_IS_COMMISSIONER, "t3"), "The commissioner looks at this trade first. If nobody answers, it goes through by itself after 24 hours.");
  });

  T("a finished season neither repeats the deadline nor invites an offer", () => {
    const over = { ...CENTRE_CLOSED, open: false, closed: "league_complete" };
    OK(!tradeRulesShown(over));
    OK(tradeRulesShown(CENTRE_NORMAL));
    EQ(tradesNoneLine(over), "No trades were made this season.");
    EQ(tradesNoneLine(CENTRE_NORMAL), "No trades yet. Make an offer to another manager.");
    EQ(tradesNoneLine({ open: false, closed: "trades_closed" }), "No trades yet.");
    EQ(tradesEntryLine(COUNTERS_QUIET, false, true), "This season's trades");
    EQ(tradesEntryLine(COUNTERS_NORMAL, false, true), "2 offers for you, 1 offer out");
  });

  T("the rules read in one line", () => {
    EQ(tradeRulesLine(CENTRE_NORMAL), "The trade deadline is after week 10. Trades go through when both managers agree.");
  });

  T("sums and names", () => {
    EQ(sideTotalText([]), "Nobody yet");
    EQ(sideTotalText([MY_PLAYERS[0]]), "1 player, 21.4 projected points");
    EQ(sideTotalText([MY_PLAYERS[0], MY_PLAYERS[1]]), "2 players, 36.6 projected points");
    EQ(joinNames(["A", "B", "C"]), "A, B and C");
    EQ(joinNames(["A", "B"]), "A and B");
    EQ(joinNames(["A"]), "A");
    EQ(joinNames([]), "");
  });

  T("a trade player maps to the shared league player", () => {
    const p = leaguePlayerOf(THEIR_PLAYERS[3]);
    EQ(p.status, "out");
    EQ(p.weeks_out, 2);
    EQ(leaguePlayerOf(MY_PLAYERS[0]).status, "healthy");
    EQ(leaguePlayerOf({ ...MY_PLAYERS[0], status: "bye" }).status, "bye");
    EQ(leaguePlayerOf({ ...MY_PLAYERS[0], status: "questionable" }).status, "healthy");
  });

  T("a counter offer starts as the mirror of the offer", () => {
    const d = counterDraft(OFFER_INCOMING);
    EQ(d.partner, "t2");
    EQ(d.give, ["p2"]);
    EQ(d.get, ["q2"]);
    EQ(d.counterOf, "o-in-1");
    EQ(startStep(d), "review");
    EQ(startStep(EMPTY_DRAFT), "partner");
    EQ(startStep({ ...EMPTY_DRAFT, partner: "t2" }), "players");
    EQ(startStep({ ...EMPTY_DRAFT, partner: "t2", give: ["p1"] }), "players");
  });

  T("picking toggles a player and stops at the limit", () => {
    let d: TradeDraft = { ...EMPTY_DRAFT, partner: "t2" };
    d = togglePlayer(d, "give", "p1", 2);
    d = togglePlayer(d, "give", "p2", 2);
    EQ(d.give, ["p1", "p2"]);
    OK(atLimit(d, "give", 2));
    EQ(togglePlayer(d, "give", "p3", 2), d);
    EQ(togglePlayer(d, "give", "p1", 2).give, ["p2"]);
    OK(!canReview(d));
    OK(canReview(togglePlayer(d, "get", "q1", 2)));
  });

  T("changing the players clears the drops that were picked for the old ones", () => {
    const d = { ...EMPTY_DRAFT, partner: "t2", give: ["p1"], get: ["q1"], drops: ["p3"] };
    EQ(togglePlayer(d, "give", "p2", 4).drops, []);
  });

  T("players that moved come off the draft", () => {
    const d = { ...EMPTY_DRAFT, partner: "t2", give: ["p1", "gone"], get: ["q1"], drops: ["p3"] };
    const pruned = pruneDraft(d, MY_PLAYERS, THEIR_PLAYERS);
    EQ(pruned.give, ["p1"]);
    EQ(pruned.drops, []);
    const same = { ...EMPTY_DRAFT, partner: "t2", give: ["p1"], get: ["q1"], drops: ["p3"] };
    EQ(pruneDraft(same, MY_PLAYERS, THEIR_PLAYERS).drops, ["p3"]);
  });

  T("drops: how many, who can be dropped, and exactly that many", () => {
    const full = CENTRE_FULL_ROSTER.you.roster;
    EQ(dropsNeeded(full, 1, 2), 1);
    EQ(dropsNeeded(full, 1, 1), 0);
    EQ(dropsNeeded(CENTRE_NORMAL.you.roster, 1, 2), 0);
    EQ(dropsNeeded(null, 1, 2), 0);
    const pool = dropPool(MY_PLAYERS, THEIR_PLAYERS, ["p1"], ["q1"]);
    OK(!pool.some((p) => p.id === "p1"));
    OK(pool.some((p) => p.id === "q1"));
    EQ(pool.length, MY_PLAYERS.length);
    EQ(toggleDrop([], "p3", 1), ["p3"]);
    EQ(toggleDrop(["p3"], "p4", 1), ["p4"]);
    EQ(toggleDrop(["p3"], "p3", 1), []);
    EQ(toggleDrop([], "p3", 0), []);
    OK(dropsReady(["p3"], 1));
    OK(!dropsReady([], 1));
    EQ(dropsDisabledReason([], 2), "Pick 2 players to drop.");
    EQ(dropsDisabledReason(["a"], 1), undefined);
    EQ(dropsLine(0), "");
    EQ(dropsLine(1, ["K"]), "Pick 1 player to drop. Your roster would be over the limit. It must include a K.");
  });

  T("the expiry before sending counts the games the server counts", () => {
    EQ(expiresLineFor(CENTRE_NORMAL), "It runs out after week 4.");
  });

  T("bodies carry the command id, the week and only what is set", () => {
    const d = { partner: "t2", give: ["p1"], get: ["q1"], drops: [], counterOf: null };
    EQ(offerBody("c-1", 3, d), { command_id: "c-1", expected_week: 3, partner: "t2", give: ["p1"], get: ["q1"] });
    EQ(offerBody("c-1", 3, { ...d, drops: ["p3"] }), { command_id: "c-1", expected_week: 3, partner: "t2", give: ["p1"], get: ["q1"], drops: ["p3"] });
    EQ(counterBody("c-2", 3, { ...d, drops: ["p3"] }), { command_id: "c-2", expected_week: 3, give: ["p1"], get: ["q1"], drops: ["p3"] });
    EQ(acceptBody("c-3", 3, []), { command_id: "c-3", expected_week: 3 });
    EQ(acceptBody("c-3", 3, ["p3"]), { command_id: "c-3", expected_week: 3, drops: ["p3"] });
    EQ(approveBody("c-4", 3), { command_id: "c-4", expected_week: 3 });
    EQ(simpleBody("c-5"), { command_id: "c-5" });
  });

  T("routes", () => {
    EQ(tradeRoute("offer"), "offer");
    EQ(tradeRoute("accept", "o-1"), "o-1/accept");
    EQ(tradeRoute("counter", "o-1"), "o-1/counter");
    EQ(tradeRoute("veto", "o-1"), "o-1/veto");
  });

  T("the same choice keeps its intent and a different choice gets a new one", () => {
    const d = { partner: "t2", give: ["p2", "p1"], get: ["q1"], drops: [], counterOf: null };
    EQ(tradeIntent("offer", null, d), tradeIntent("offer", null, { ...d, give: ["p1", "p2"] }));
    OK(tradeIntent("offer", null, d) !== tradeIntent("offer", null, { ...d, get: ["q2"] }));
    OK(tradeIntent("offer", null, d) !== tradeIntent("offer", null, { ...d, drops: ["p3"] }));
    EQ(tradeIntent("accept", "o-1"), "accept:o-1");
  });

  T("a sent offer says who it went to and when it runs out", () => {
    const out = tradeOutcome("offer", RES_OFFER_SENT, null, { team: "Blitz Bros" });
    EQ(out, { kind: "done", lines: ["Offer sent to Blitz Bros.", "It runs out after week 4."], tradeId: "o-new-1" });
    EQ(tradeOutcome("counter", RES_OFFER_SENT, null, { team: "Blitz Bros" }).kind, "done");
  });

  T("accepting says it is done, or that it waits for the commissioner, with the time in the reader's zone", () => {
    EQ(tradeOutcome("accept", RES_ACCEPTED, null, { receives: "Silas Kane" }), { kind: "done", lines: ["The trade is done.", "Silas Kane joined your team."], tradeId: "o-in-1" });
    const review = tradeOutcome("accept", RES_ACCEPTED_REVIEW, null, { locale: EN, timeZone: NY });
    OK(review.kind === "done" && review.lines[0] === "You both agreed. The trade now waits for the commissioner.");
    OK(review.kind === "done" && review.lines[1].includes("9:00") && !review.lines[1].includes("UTC"));
  });

  T("the other answers", () => {
    EQ(tradeOutcome("decline", RES_DECLINED, null).kind === "done" && (tradeOutcome("decline", RES_DECLINED, null) as { lines: string[] }).lines, ["Offer declined."]);
    EQ((tradeOutcome("cancel", RES_CANCELLED, null) as { lines: string[] }).lines, ["Offer cancelled."]);
    EQ((tradeOutcome("approve", RES_APPROVED, null) as { lines: string[] }).lines, ["Trade approved. It is done."]);
    EQ((tradeOutcome("veto", RES_VETOED, null) as { lines: string[] }).lines, ["Trade vetoed. Nothing changed on either team."]);
  });

  T("a full roster sends the person to the review step with the exact number to drop", () => {
    const out = tradeOutcome("offer", RES_ROSTER_FULL, null);
    EQ(out.kind, "refused");
    if (out.kind === "refused") {
      EQ(out.step, "review");
      EQ(out.needDrops, 1);
      EQ(out.end, false);
      EQ(out.positions, undefined);
    }
    const k = tradeOutcome("offer", RES_ROSTER_FULL_KICKER, null);
    if (k.kind === "refused") EQ(k.positions, ["K"]);
    EQ(stepAfter(out, "players"), "review");
  });

  T("a changed week reads the league again and stays on review", () => {
    const out = tradeOutcome("offer", RES_WEEK_MISMATCH, null);
    if (out.kind === "refused") {
      EQ(out.step, "review");
      EQ(out.reload, true);
    } else OK(false);
  });

  T("moved players send the person back to pick again", () => {
    const out = tradeOutcome("offer", RES_PLAYERS_MOVED, null);
    if (out.kind === "refused") {
      EQ(out.step, "players");
      EQ(out.reload, true);
    } else OK(false);
    const s = tradeOutcome("offer", RES_SINGLETON, null);
    if (s.kind === "refused") EQ(s.step, "players");
    else OK(false);
  });

  T("a locked game keeps everything and stays on review", () => {
    const out = tradeOutcome("offer", RES_WEEK_LOCKED, null);
    if (out.kind === "refused") {
      EQ(out.step, "review");
      EQ(out.end, false);
    } else OK(false);
  });

  T("closed trading, caps and closed offers end the flow with the server's words", () => {
    for (const [res, text] of [
      [RES_CLOSED, "The trade deadline has passed."],
      [RES_CAP, "You and that team can have at most 2 open offers between you."],
      [RES_OFFER_CLOSED, "That offer is no longer open."],
      [RES_NOT_AVAILABLE, "Trades between people are not open yet."],
    ] as const) {
      const out = tradeOutcome("offer", res, null);
      if (out.kind === "refused") {
        EQ(out.message, text);
        EQ(out.end, true);
        EQ(out.step, null);
      } else OK(false);
    }
  });

  T("a lost connection says try again and a bad request says why", () => {
    EQ(tradeOutcome("offer", null, new Error("offline")), { kind: "retry", message: "Could not send that. Try again." });
    const bad = tradeOutcome("offer", null, Object.assign(new Error("Pick 1 to 4 players."), { status: 422 }));
    EQ(bad.kind, "refused");
    EQ(tradeOutcome("offer", null, Object.assign(new Error("Request failed"), { status: 422 })).kind, "retry");
  });

  T("a reason without a message gets our words", () => {
    EQ(tradeReasonMessage("offers_per_week"), "You can make at most 10 offers in one game week.");
    EQ(tradeReasonMessage("nothing_like_it"), "Could not send that. Try again.");
    EQ(tradeReasonMessage("busy", "Request failed"), "A game is being played right now. Try again in a minute.");
  });

  T("the page says why it cannot show", () => {
    EQ(tradesBlocked({ ok: true, reason: "" }), null);
    EQ(tradesBlocked({ ok: false, reason: "league_not_found" })?.gone, true);
    EQ(tradesBlocked({ ok: false, reason: "not_available" })?.title, "Trades are not open yet");
    EQ(tradesBlocked({ ok: false, reason: "people_trades_not_available" })?.gone, false);
    EQ(tradesBlocked({ ok: false, reason: "league_not_playing" })?.subtitle, "Trades open once the season has started.");
  });

  T("confirm lines say who leaves, who arrives and who is dropped", () => {
    EQ(summaryLines(OFFER_INCOMING), ["You send Dante Rook.", "Blitz Bros sends Silas Kane."]);
    EQ(acceptLines(OFFER_INCOMING_NEEDS_DROP, [MY_PLAYERS[4]]), ["You send Eli Brandt.", "Blitz Bros sends Jonah Reyes and Orrin Tate.", "You drop Theo Marsh."]);
    EQ(summaryLines(OFFER_WAITING), ["Blitz Bros sends Orrin Tate.", "Hail Mary FC sends Ramon Voss."]);
    EQ(summaryLines({ ...OFFER_WAITING, from_drops: [MY_PLAYERS[4]] }).pop(), "Blitz Bros drops Theo Marsh.");
  });

  T("the lobby's trade rules read as pills and as summary lines", () => {
    EQ(deadlinePillLabel(8), "8");
    EQ(deadlinePillLabel("none"), "None");
    EQ(reviewPillLabel("commissioner"), "Commissioner");
    EQ(reviewPillLabel("none"), "None");
    EQ(ruleLines(LEAGUE_RULES_WITH_TRADES).map((l) => `${l.label}: ${l.text}`).slice(2), ["Trade deadline: After week 10", "Trade review: The commissioner can approve or veto every trade"]);
    EQ(ruleLines(LOBBY_TRADES_AS_MEMBER.rules).length, 4);
    EQ(ruleLines({ playoff_teams: LEAGUE_RULES_WITH_TRADES.playoff_teams, draft_order: LEAGUE_RULES_WITH_TRADES.draft_order }).length, 2);
  });

  T("a save sends only the trade rule that changed", () => {
    const rules = LOBBY_TRADES_AS_HOST.rules;
    const members = LOBBY_TRADES_AS_HOST.members;
    const base = { playoff: 6, mode: "lot" as const, order: [] as string[] };
    EQ(rulesBody(rules, members, { ...base, deadline: 10, review: "none" }, false), {});
    EQ(rulesBody(rules, members, { ...base, deadline: "none", review: "none" }, false), { trade_deadline: "none" });
    EQ(rulesBody(rules, members, { ...base, deadline: 10, review: "commissioner" }, false), { trade_review: "commissioner" });
    EQ(rulesBody({ ...rules!, trade_deadline: undefined, trade_review: undefined }, members, { ...base, deadline: 6, review: "commissioner" }, false), {});
  });


  T("an AI team's answer time is in the reader's own time, or says the league is paused", () => {
    OK(/Jan 5.*10:10\sAM/.test(aiAnswerLine({ answer_by: "2027-01-05T15:10:00Z" }, EN, NY)));
    EQ(aiAnswerLine({ answer_by: null, paused: true }), "The league is paused, so the answer comes after games start again.");
    EQ(aiAnswerLine({ answer_by: null }), "");
  });

  T("an open offer says who has it and when the answer comes", () => {
    const base = { to: { name: "Wolves" }, to_ai: true, answer_by: "2027-01-05T15:10:00Z", paused: false };
    EQ(outgoingLine(base, EN, NY).replace(/\s/g, " "), "Wolves answers by Tue, Jan 5 at 10:10 AM EST.");
    EQ(outgoingLine({ ...base, answer_by: null, paused: true }), "Wolves answers after the league starts again.");
    EQ(outgoingLine({ ...base, to_ai: false, answer_by: null }), "Waiting for Wolves to answer.");
  });

  T("a sent offer to an AI team says when it answers; to a person it says nothing about a time", () => {
    const ai = queuedLines({ to_ai: true, answer_by: "2027-01-05T15:10:00Z", answer_text: "Soon.", expires_after_week: 4 }, "Wolves", EN, NY);
    EQ(ai.length, 4);
    EQ(ai[0], "Offer sent to Wolves.");
    EQ(ai[2], "Soon.");
    EQ(queuedLines({ to_ai: false, expires_after_week: 4 }, "Pine Ridge"), ["Offer sent to Pine Ridge.", "It runs out after week 4."]);
    EQ(queuedLines({ to_ai: true, duplicate: true, paused: true }, "Wolves")[0], "You already sent this offer to Wolves.");
  });

  T("the offer route's AI answer reaches the done lines", () => {
    const out = tradeOutcome("offer", { ok: true, reason: "", trade_id: "t", to_ai: true, paused: true, expires_after_week: 3 }, null, { team: "Wolves" });
    EQ(out.kind, "done");
    OK(out.kind === "done" && out.lines.includes("The league is paused, so the answer comes after games start again."));
  });

  T("the inbox owns open offers; the ledger keeps the commissioner's queue, the league's trades and past offers", () => {
    const keys = tradeLedger(CENTRE_REVIEW_COMMISSIONER).map((s) => s.key);
    OK(keys.every((k) => k === "waiting" || k === "league" || k === "recent"));
    OK(!tradeLedger(CENTRE_NORMAL).some((s) => s.key === "incoming" || s.key === "outgoing"));
  });

  T("a link preselects a partner and players and survives a round trip", () => {
    EQ(tradesPathWith("L 1"), "/sim-leagues/L%201/trades");
    EQ(tradesPathWith("L1", { partner: "2", get: "p9" }), "/sim-leagues/L1/trades?partner=2&get=p9");
    const q = new URLSearchParams("partner=2&give=p1");
    EQ(tradeLinkFrom((k) => q.get(k)), { partner: "2", get: undefined, give: "p1" });
    EQ(tradeLinkFrom(() => null), null);
    EQ(TRADES_AI_TAG, "AI");
  });

  T("the new refusals have words", () => {
    EQ(tradeReasonMessage("ai_trades_not_available"), "Trades with AI teams are not open in real NFL leagues yet.");
    EQ(tradeReasonMessage("partner_trade_limit"), "That team has made all the trades it will this season.");
    EQ(tradeReasonMessage("duplicate_offer"), "You already made that offer this week.");
  });
});
