import { describe, expect, it } from "vitest";

import {
  draftOrderStart, friendRuleRows, moveRef, refName, ruleLines, ruleShortValue, rulesBody, seatJoinBody, seatReasonMessage, seatStart, switchList, switchesBody, visitorSeatStage,
} from "./simFriendRules";
import {
  LOBBY_RULES, LOBBY_RULES_AS_HOST, LOBBY_RULES_AS_MEMBER, LOBBY_STARTED_NO_OPEN_SEATS, LOBBY_STARTED_ONE_OPEN_SEAT, LOBBY_STARTED_OPEN_SEATS, LOBBY_STARTED_REMOVED,
} from "./simFriendCommissionerFixtures";
import { LOBBY_AS_HOST } from "./simFriendFixtures";

import type { LobbyRules } from "./simFriendRules";

const T = it;
const EQ = (a: unknown, b: unknown) => expect(a).toEqual(b);
const OK = (v: unknown, msg?: string) => expect(Boolean(v), msg).toBe(true);

describe("simFriendRules", () => {
const M = LOBBY_RULES_AS_HOST.members;

T("members see both rules as lines, with names for a set order", () => {
  EQ(ruleLines(LOBBY_RULES_AS_HOST.rules, M), [
    { key: "playoff_teams", label: "Playoff teams", text: "6 teams" },
    { key: "draft_order", label: "Draft order", text: "Drawn by lot when the league starts" },
  ]);
  const set = ruleLines(LOBBY_RULES_AS_MEMBER.rules, LOBBY_RULES_AS_MEMBER.members);
  EQ(set[1].text, "Set by the commissioner: Blitz Bros, Sunday Crew, Hail Mary FC");
  EQ(ruleLines({ playoff_teams: { current: 4, text: "4 teams", locked: true }, draft_order: { current: "lot", text: "Drawn by lot when the league starts", locked: true } })[0].text, "4 teams");
  EQ(ruleLines(undefined), []);
});

T("the order starts from the saved one, with newcomers behind, and moves one step", () => {
  EQ(draftOrderStart(LOBBY_RULES, M), ["ref-aaaa1", "ref-bbbb2", "ref-cccc3"]);
  EQ(draftOrderStart(LOBBY_RULES_AS_MEMBER.rules, M), ["ref-bbbb2", "ref-aaaa1", "ref-cccc3"]);
  EQ(draftOrderStart({ draft_order: { ...LOBBY_RULES_AS_MEMBER.rules!.draft_order, order: ["ref-gone", "ref-cccc3"] } }, M), ["ref-cccc3", "ref-aaaa1", "ref-bbbb2"]);
  EQ(moveRef(["a", "b", "c"], 1, -1), ["b", "a", "c"]);
  EQ(moveRef(["a", "b", "c"], 1, 1), ["a", "c", "b"]);
  EQ(moveRef(["a", "b"], 0, -1), ["a", "b"]);
  EQ(moveRef(["a", "b"], 1, 1), ["a", "b"]);
  EQ(refName("ref-bbbb2", M), "Blitz Bros");
  EQ(refName("zzz", M), "A manager");
});

T("only what changed is sent", () => {
  const same = { playoff: 6, mode: "lot" as const, order: draftOrderStart(LOBBY_RULES, M) };
  EQ(rulesBody(LOBBY_RULES, M, same, false), {});
  EQ(rulesBody(LOBBY_RULES, M, { ...same, playoff: 8 }, false), { playoff_teams: 8 });
  EQ(rulesBody(LOBBY_RULES, M, { ...same, playoff: 8 }, true), {});
  EQ(rulesBody(LOBBY_RULES, M, { ...same, mode: "set" }, false), { draft_order: { mode: "set", order: same.order } });
  const moved = moveRef(same.order, 0, 1);
  EQ(rulesBody(LOBBY_RULES, M, { ...same, mode: "set", order: moved }, false), { draft_order: { mode: "set", order: moved } });
  const setRules = LOBBY_RULES_AS_MEMBER.rules;
  EQ(rulesBody(setRules, M, { playoff: 6, mode: "lot", order: [] }, false), { draft_order: { mode: "lot" } });
  EQ(rulesBody(undefined, M, same, false), {});
});

T("a visitor of a started league sees open teams, a removal, or none", () => {
  EQ(visitorSeatStage(LOBBY_STARTED_OPEN_SEATS), "seats");
  EQ(visitorSeatStage(LOBBY_STARTED_NO_OPEN_SEATS), "closed");
  EQ(visitorSeatStage(LOBBY_STARTED_REMOVED), "removed");
  EQ(visitorSeatStage(LOBBY_AS_HOST), null);
  EQ(visitorSeatStage({ ...LOBBY_STARTED_OPEN_SEATS, is_member: true }), null);
  EQ(visitorSeatStage({ started: true, is_member: false }), null);
  EQ(seatStart(LOBBY_STARTED_ONE_OPEN_SEAT.open_seats!), "t4");
  EQ(seatStart(LOBBY_STARTED_OPEN_SEATS.open_seats!), null);
  EQ(seatJoinBody("t3"), { seat: "t3" });
});

T("refused seats are said in plain words", () => {
  for (const r of ["seat_taken", "no_open_seats", "removed_from_league", "lobby_full", "lobby_started"]) OK(seatReasonMessage(r).length > 10, r);
  EQ(seatReasonMessage("seat_taken", "Mine."), "Mine.");
  EQ(seatReasonMessage("weird"), "Could not take that team. Try again.");
});


T("the switches show as rules lines and only the changed ones are sent", () => {
  const sw = (label: string, current: boolean) => ({ label, current, text: current ? "On words" : "Off words" });
  const rules: LobbyRules = { ...(LOBBY_RULES_AS_HOST.rules as LobbyRules), ai_takeover: sw("AI GM takes over for people who are away", true), best_lineup: sw("Best lineup every week", false) };
  const lines = ruleLines(rules, M).filter((l) => l.key === "ai_takeover" || l.key === "best_lineup");
  EQ(lines, [{ key: "ai_takeover", label: "AI GM takes over for people who are away", text: "On words" }, { key: "best_lineup", label: "Best lineup every week", text: "Off words" }]);
  const picked = { playoff: rules.playoff_teams.current, mode: "lot" as const, order: [], switches: { ai_takeover: false, best_lineup: false } };
  EQ(rulesBody(rules, M, picked, false).ai_takeover, false);
  EQ("best_lineup" in rulesBody(rules, M, picked, false), false);
});

});

describe("the draft line of the lobby rules", () => {
  const base = { ...LOBBY_RULES_AS_MEMBER.rules } as unknown as Parameters<typeof ruleLines>[0] & object;
  T("shows when the draft is live, so everyone sees the draft time", () => {
    const lines = ruleLines({ ...base, draft: { type: "live", text: "Live draft, Saturday at 8:00 PM ET", seconds: 90, start_at: "2027-08-29T00:00:00Z", start_text: "Saturday at 8:00 PM ET" } }, LOBBY_RULES_AS_MEMBER.members);
    EQ(lines.find((l) => l.key === "draft")?.text, "Live draft, Saturday at 8:00 PM ET");
  });
  T("is left out for an automatic draft", () => {
    EQ(ruleLines({ ...base, draft: { type: "auto", text: "Automatic", seconds: 90, start_at: null, start_text: null } }, LOBBY_RULES_AS_MEMBER.members).some((l) => l.key === "draft"), false);
  });
});

describe("the autosub switch", () => {
  const sw = (current: boolean) => ({ label: "Autosub", current, text: current ? "A bench player takes the spot of a starter who does not play" : "A starter who does not play scores nothing", editable: true });
  const host = LOBBY_RULES_AS_HOST.rules as LobbyRules;
  T("sits between best lineup and free pickups in the rules list and the switch list", () => {
    const rules: LobbyRules = { ...host, best_lineup: { ...sw(true), label: "Best lineup every week" }, autosub: sw(true), free_pickups: { ...sw(true), label: "Free pickups after waivers" } };
    EQ(switchList(rules).map((s) => s.key), ["best_lineup", "autosub", "free_pickups"]);
    EQ(ruleLines(rules, LOBBY_RULES_AS_HOST.members).filter((l) => ["best_lineup", "autosub", "free_pickups"].includes(l.key)).map((l) => l.key), ["best_lineup", "autosub", "free_pickups"]);
  });
  T("is absent with no gap when the server does not send it (a real league, an older server)", () => {
    EQ(switchList({ ...host, best_lineup: { ...sw(true), label: "Best lineup every week" } }).map((s) => s.key), ["best_lineup"]);
    EQ(ruleLines(host, LOBBY_RULES_AS_HOST.members).some((l) => l.key === "autosub"), false);
    EQ(switchList(undefined), []);
  });
  T("only a changed autosub switch is sent", () => {
    const rules: LobbyRules = { ...host, autosub: sw(true) };
    EQ(switchesBody(rules, { autosub: false }), { autosub: false });
    EQ(switchesBody(rules, { autosub: true }), {});
  });
});

describe("the AI team trades switch", () => {
  const sw = (current: boolean) => ({ label: "AI GMs trade with each other", current, text: current ? "AI GMs trade with each other" : "AI GMs do not trade with each other", editable: true });
  const host = LOBBY_RULES_AS_HOST.rules as LobbyRules;
  T("sits after best lineup in the switch list and the rules lines", () => {
    const rules: LobbyRules = { ...host, best_lineup: { ...sw(true), label: "Best lineup every week" }, ai_team_trades: sw(false), autosub: { ...sw(true), label: "Autosub" } };
    EQ(switchList(rules).map((s) => s.key), ["best_lineup", "ai_team_trades", "autosub"]);
    EQ(ruleLines(rules, LOBBY_RULES_AS_HOST.members).filter((l) => l.key === "ai_team_trades"), [{ key: "ai_team_trades", label: "AI GMs trade with each other", text: "AI GMs do not trade with each other" }]);
  });
  T("is a short row with its own name, On or Off, and the server sentence to open", () => {
    const rows = friendRuleRows({ ...host, ai_team_trades: sw(false) }, LOBBY_RULES_AS_HOST.members).filter((r) => r.key === "ai_team_trades");
    EQ(rows.map((r) => [r.label, r.value, r.glyph, r.detail]), [["AI GM trades", "Off", "trade", "AI GMs do not trade with each other"]]);
    EQ(ruleShortValue("ai_team_trades", true, "x"), "On");
  });
  T("is absent with no gap from a server that does not send it", () => {
    EQ(switchList(host).some((s) => s.key === "ai_team_trades"), false);
  });
  T("only a changed switch is sent", () => {
    const rules: LobbyRules = { ...host, ai_team_trades: sw(false) };
    EQ(switchesBody(rules, { ai_team_trades: true }), { ai_team_trades: true });
    EQ(switchesBody(rules, { ai_team_trades: false }), {});
  });
});
