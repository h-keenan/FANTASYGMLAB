import assert from 'node:assert/strict';
import test from 'node:test';

import { commissionerRows } from './simFriendCommissioner.ts';
import { friendReasonMessage, friendStage } from './simFriendLeague.ts';
import { visitorSeatStage } from './simFriendRules.ts';
import { offerLine, tradeSections, tradesClosedLine } from './simFriendTrades.ts';
import { asDaily, dailyReasonMessage } from './simDaily.ts';
import { asDay, asLobby, leagueGoneTitle, leagueReasonMessage, leagueScreen } from './simLeagues.ts';
import { SERVER_ANSWERS as A } from './simServerAnswers.ts';

// The answers in simServerAnswers.ts come from the real routes (scripts/sim_page_fixtures.py); these tests read them with the app's own helpers.
// Web twin of this file: web-next/src/lib/simServerAnswers.test.ts (vitest).

const ANSWERS = A as Record<string, any>;
const GENERIC = 'Something went wrong. Try again.';

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, out));
  return out;
}

test('real answers never carry a dash or the old word for the commissioner in any sentence', () => {
  for (const [name, answer] of Object.entries(ANSWERS)) {
    for (const text of strings(answer)) {
      assert.doesNotMatch(text, /—|–/, name);
      assert.doesNotMatch(text, /\bhost\b/i, name);
    }
  }
});

test('real answers send a league page its screen', () => {
  assert.equal(leagueScreen(ANSWERS.ranked_home_visitor), 'lobby');
  assert.equal(leagueScreen(ANSWERS.league_home_starting), 'lobby');
  for (const name of ['ranked_home_day1', 'ranked_home_versus_person', 'league_home_week1_host', 'league_home_paused_host', 'league_home_playoffs']) {
    assert.equal(leagueScreen(ANSWERS[name]), 'day', name);
    assert.notEqual(asDay(ANSWERS[name]), null, name);
  }
  for (const name of ['ranked_home_complete', 'league_home_complete']) assert.equal(leagueScreen(ANSWERS[name]), 'final', name);
  for (const name of ['league_home_not_member', 'ranked_home_not_member']) assert.equal(leagueScreen(ANSWERS[name]), 'gone', name);
  assert.ok((asLobby(ANSWERS.league_home_starting)?.lobby.seats.length ?? 0) > 0);
});

test('somebody removed from a friend league, or whose seat an AI GM took, is told so on the league page', () => {
  for (const name of ['league_home_removed', 'league_home_handed_to_ai']) {
    const res = ANSWERS[name];
    assert.equal(leagueScreen(res), 'gone', name);
    assert.equal(leagueGoneTitle(res.reason), 'You are not in this league', name);
    assert.equal(leagueReasonMessage(res.reason, res.message), res.message, name);
  }
  assert.equal(leagueGoneTitle(ANSWERS.league_home_not_member.reason), 'League not found');
});

test('somebody the commissioner removed is told so on the lobby page, and "you left" stays for a seat handed to an AI GM', () => {
  const removed = ANSWERS.lobby_removed.lobby;
  const handed = ANSWERS.lobby_handed_to_ai.lobby;
  assert.equal(removed.removed, true);
  assert.notEqual(friendStage(removed), 'left');
  assert.equal(visitorSeatStage(removed), 'removed');
  assert.equal(friendStage(handed), 'left');
  assert.notEqual(visitorSeatStage(handed), 'removed');
});

test('every refusal has words a person can read', () => {
  for (const [name, res] of Object.entries(ANSWERS)) {
    if (res.ok !== false || !res.reason || name === 'ranked_profile_unknown') continue;
    const text = name.startsWith('lobby_') ? friendReasonMessage(res.reason, res.message) : leagueReasonMessage(res.reason, res.message);
    assert.notEqual(text, '', name);
    assert.doesNotMatch(text, /[a-z]+_[a-z]+/, name);
    if (name.startsWith('league_') || name.startsWith('ranked_')) assert.notEqual(text, GENERIC, name);
  }
});

test('the commissioner rows and the trade lists have no gap', () => {
  for (const name of ['league_home_week1_host', 'league_home_paused_host', 'league_home_host_tools', 'league_home_new_commissioner']) {
    const rows = commissionerRows(ANSWERS[name].friend.commissioner, Date.parse('2027-01-04T12:00:00Z'), 'en-US', 'UTC');
    assert.equal(rows.length, 5, name);
    for (const row of rows) assert.notEqual(row.value, '', `${name} ${row.key}`);
  }
  for (const [name, centre] of Object.entries(ANSWERS)) {
    if (!name.startsWith('trades_') || centre.ok === false) continue;
    for (const section of tradeSections(centre)) for (const offer of section.offers) assert.notEqual(offerLine(offer), '', `${name} ${offer.id}`);
    if (!centre.open) assert.notEqual(tradesClosedLine(centre), '', name);
  }
});

test('every Daily Season answer reads, in all three modes', () => {
  for (const [name, res] of Object.entries(ANSWERS)) {
    if (!/^daily_(takeover|rescue|draft|signed|next)/.test(name) || /board|pick_screen/.test(name)) continue;
    assert.notEqual(asDaily(res), null, name);
    assert.notEqual(dailyReasonMessage(res.reason, res.message), '', name);
  }
  assert.equal(asDaily(ANSWERS.daily_draft_before)?.theme.seat?.teams, 12);
  assert.notEqual(asDaily(ANSWERS.daily_draft_finished)?.you.result, null);
});
