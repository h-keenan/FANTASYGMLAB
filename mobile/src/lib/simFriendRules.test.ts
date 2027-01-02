import assert from 'node:assert/strict';
import test from 'node:test';

import {
  draftOrderStart, friendRuleRows, moveRef, refName, ruleLines, ruleShortValue, rulesBody, seatJoinBody, seatReasonMessage, seatStart, switchList, switchesBody, visitorSeatStage,
} from './simFriendRules.ts';
import {
  LOBBY_RULES, LOBBY_RULES_AS_HOST, LOBBY_RULES_AS_MEMBER, LOBBY_STARTED_NO_OPEN_SEATS, LOBBY_STARTED_ONE_OPEN_SEAT, LOBBY_STARTED_OPEN_SEATS, LOBBY_STARTED_REMOVED,
} from './simFriendCommissionerFixtures.ts';
import { LOBBY_AS_HOST } from './simFriendFixtures.ts';

import type { LobbyRules } from './simFriendRules.ts';

const T = test;
const EQ = (a: unknown, b: unknown) => assert.deepEqual(a, b);
const OK = (v: unknown, msg?: string) => {
  if (!v) assert.fail(msg ?? 'expected a true value');
};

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

T('the lobby rules show the draft line when the draft is live', () => {
  const base = { ...LOBBY_RULES_AS_MEMBER.rules } as unknown as Parameters<typeof ruleLines>[0] & object;
  const lines = ruleLines({ ...base, draft: { type: 'live', text: 'Live draft, Saturday at 8:00 PM ET', seconds: 90, start_at: '2027-08-29T00:00:00Z', start_text: 'Saturday at 8:00 PM ET' } }, LOBBY_RULES_AS_MEMBER.members);
  EQ(lines.find((l) => l.key === 'draft')?.text, 'Live draft, Saturday at 8:00 PM ET');
  EQ(ruleLines({ ...base, draft: { type: 'auto', text: 'Automatic', seconds: 90, start_at: null, start_text: null } }, LOBBY_RULES_AS_MEMBER.members).some((l) => l.key === 'draft'), false);
});

const autosubSwitch = (current: boolean, label = 'Autosub') => ({ label, current, text: current ? 'A bench player takes the spot of a starter who does not play' : 'A starter who does not play scores nothing', editable: true });
const hostRules = LOBBY_RULES_AS_HOST.rules as LobbyRules;

test('the autosub switch sits between best lineup and free pickups', () => {
  const rules: LobbyRules = { ...hostRules, best_lineup: autosubSwitch(true, 'Best lineup every week'), autosub: autosubSwitch(true), free_pickups: autosubSwitch(true, 'Free pickups after waivers') };
  assert.deepEqual(switchList(rules).map((s) => s.key), ['best_lineup', 'autosub', 'free_pickups']);
  assert.deepEqual(ruleLines(rules, LOBBY_RULES_AS_HOST.members).filter((l) => ['best_lineup', 'autosub', 'free_pickups'].includes(l.key)).map((l) => l.key), ['best_lineup', 'autosub', 'free_pickups']);
});

test('autosub is absent with no gap when the server does not send it (real league, older server)', () => {
  assert.deepEqual(switchList({ ...hostRules, best_lineup: autosubSwitch(true, 'Best lineup every week') }).map((s) => s.key), ['best_lineup']);
  assert.equal(ruleLines(hostRules, LOBBY_RULES_AS_HOST.members).some((l) => l.key === 'autosub'), false);
  assert.deepEqual(switchList(undefined), []);
});

test('only a changed autosub switch is sent', () => {
  const rules: LobbyRules = { ...hostRules, autosub: autosubSwitch(true) };
  assert.deepEqual(switchesBody(rules, { autosub: false }), { autosub: false });
  assert.deepEqual(switchesBody(rules, { autosub: true }), {});
});

test('the AI team trades switch sits after best lineup and is a short row', () => {
  const sw = (current: boolean) => ({ label: 'AI GMs trade with each other', current, text: current ? 'AI GMs trade with each other' : 'AI GMs do not trade with each other', editable: true });
  const rules: LobbyRules = { ...hostRules, best_lineup: { ...sw(true), label: 'Best lineup every week' }, ai_team_trades: sw(false), autosub: { ...sw(true), label: 'Autosub' } };
  assert.deepEqual(switchList(rules).map((s) => s.key), ['best_lineup', 'ai_team_trades', 'autosub']);
  assert.deepEqual(ruleLines(rules, LOBBY_RULES_AS_HOST.members).filter((l) => l.key === 'ai_team_trades'), [{ key: 'ai_team_trades', label: 'AI GMs trade with each other', text: 'AI GMs do not trade with each other' }]);
  const rows = friendRuleRows(rules, LOBBY_RULES_AS_HOST.members).filter((r) => r.key === 'ai_team_trades');
  assert.deepEqual(rows.map((r) => [r.label, r.value, r.glyph, r.detail]), [['AI GM trades', 'Off', 'trade', 'AI GMs do not trade with each other']]);
  assert.equal(ruleShortValue('ai_team_trades', true, 'x'), 'On');
  assert.deepEqual(switchesBody(rules, { ai_team_trades: true }), { ai_team_trades: true });
  assert.deepEqual(switchesBody(rules, { ai_team_trades: false }), {});
  assert.equal(switchList(hostRules).some((s) => s.key === 'ai_team_trades'), false);
});
