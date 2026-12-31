import assert from 'node:assert/strict';
import test from 'node:test';

import { commissionerRows } from './simFriendCommissioner.ts';
import { friendReasonMessage, friendStage } from './simFriendLeague.ts';
import { visitorSeatStage } from './simFriendRules.ts';
import { offerLine, tradeSections, tradesBlocked, tradesClosedLine } from './simFriendTrades.ts';
import { asDaily, canReportDailyRow, dailyReasonMessage } from './simDaily.ts';
import { asDay, asLobby, leagueGoneTitle, leagueReasonMessage, leagueScreen } from './simLeagues.ts';
import { asGauntlet, asNightBoard, asPast, canLeave, gauntletCardView, gauntletHeadline, gauntletMain, gauntletReasonMessage, gauntletUnavailable, nightStatusLine, youLine } from './simGauntlet.ts';
import { bidFrom, bidMax, claimSubtitle, logBid, nightDetail, nightTag, overCommitted, waiverStart, wireLine } from './simFriendWaivers.ts';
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
  for (const name of ['ranked_home_versus_person', 'league_home_paused_host']) {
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
  for (const name of ['league_home_paused_host']) {
    const rows = commissionerRows(ANSWERS[name].friend.commissioner, Date.parse('2027-01-04T12:00:00Z'), 'en-US', 'UTC');
    assert.equal(rows.length, 6, name);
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

const STAGES: Record<string, string> = {
  gauntlet_none: 'none', gauntlet_signup_not_in: 'signup', gauntlet_signup_in: 'signup', gauntlet_waiting_for_draw: 'waiting', gauntlet_drawn: 'waiting',
  gauntlet_pool_stage: 'pool_stage', gauntlet_knockout: 'knockout', gauntlet_finished: 'finished', gauntlet_finished_stranger: 'finished', gauntlet_put_off: 'put_off',
};

test('the Gauntlet has every stage, with a headline and a card in plain words', () => {
  for (const [name, stage] of Object.entries(STAGES)) {
    const g = asGauntlet(ANSWERS[name] as never);
    assert.notEqual(g, null, name);
    assert.equal(g!.stage, stage, name);
    assert.notEqual(gauntletHeadline(g!), '', name);
    const card = gauntletCardView(g!, Date.parse('2027-01-10T12:00:00Z'), 'en-US', 'UTC');
    for (const text of strings(card)) assert.doesNotMatch(text, /undefined|null|NaN|\[object|_/, name);
    assert.ok(['enter', 'lineup', 'pool', 'none'].includes(gauntletMain(g!)), name);
  }
});

test('the Gauntlet counts the people who entered on every read, before the draw too', () => {
  assert.ok(asGauntlet(ANSWERS.gauntlet_signup_in as never)!.field!.people >= 20);
  assert.ok(asGauntlet(ANSWERS.gauntlet_waiting_for_draw as never)!.field!.people >= 20);
  assert.doesNotMatch(ANSWERS.gauntlet_waiting_for_draw.message, /Pools are set/);
  assert.match(ANSWERS.gauntlet_drawn.message, /^Pools are set/);
});

test('the Gauntlet lets somebody who is in leave, and nobody else', () => {
  assert.equal(canLeave(asGauntlet(ANSWERS.gauntlet_signup_in as never)!), true);
  assert.equal(canLeave(asGauntlet(ANSWERS.gauntlet_signup_not_in as never)!), false);
  assert.doesNotMatch(youLine(asGauntlet(ANSWERS.gauntlet_finished_stranger as never)!), /undefined|null/);
});

test('the Gauntlet reads its night boards, its past list and every refusal', () => {
  assert.ok(asNightBoard(ANSWERS.gauntlet_night_board as never)!.items.length > 0);
  assert.notEqual(nightStatusLine(asNightBoard(ANSWERS.gauntlet_night_board as never)!), '');
  assert.notEqual(asPast(ANSWERS.gauntlet_results as never), null);
  for (const name of ['gauntlet_enter_closed', 'gauntlet_night_not_ready', 'gauntlet_night_unknown', 'gauntlet_put_off_enter']) {
    const res = ANSWERS[name];
    assert.equal(res.ok, false, name);
    assert.notEqual(gauntletReasonMessage(res.reason, res.message), GENERIC, name);
    assert.equal(gauntletUnavailable(res), false, name);
  }
  assert.equal(ANSWERS.gauntlet_leave_again.changed, false);
});

test('the waiver rule chosen in the lobby is read back', () => {
  const w = ANSWERS.waiver_lobby_bidding.lobby.rules.waiver;
  assert.equal(w.current, 'bidding');
  assert.deepEqual(waiverStart(ANSWERS.waiver_lobby_bidding.lobby.rules), { mode: 'bidding', budget: w.budget });
});

test('the waiver pages show your own place or money, never anybody elses', () => {
  assert.equal(wireLine(ANSWERS.waiver_rolling_free_agents.wire), ANSWERS.waiver_rolling_free_agents.wire.text);
  assert.equal(wireLine(ANSWERS.waiver_bid_free_agents.wire), 'Budget: 100 of 100 left');
  assert.equal(bidMax(ANSWERS.waiver_bid_free_agents.wire), 100);
  assert.equal(bidMax(ANSWERS.waiver_rolling_free_agents.wire), null);
});

test('a claim and a bid are answered in plain words', () => {
  assert.equal(ANSWERS.waiver_rolling_claim_ok.ok, true);
  for (const name of ['waiver_bid_missing', 'waiver_bid_too_high']) {
    assert.equal(ANSWERS[name].ok, false, name);
    assert.notEqual(leagueReasonMessage(ANSWERS[name].reason, ANSWERS[name].message), GENERIC, name);
  }
  assert.ok(ANSWERS.waiver_bid_ann_ok.ok && ANSWERS.waiver_bid_ben_ok.ok);
  assert.equal(bidFrom('30', 100).value, 30);
  assert.equal(bidFrom('101', 100).message, ANSWERS.waiver_bid_too_high.message); // the page says what the server says
  const pending = ANSWERS.waiver_bid_lineup_pending;
  assert.deepEqual(pending.claims.map((c: { bid?: number }) => c.bid), [30]);
  assert.equal(overCommitted(pending.claims, pending.wire), false);
  assert.doesNotMatch(claimSubtitle(pending.claims[0], 0, 1, pending.wire), /undefined|null/);
});

test('the night is shown to its own team and nobody sees somebody elses losing bid', () => {
  const claims = (log: { last_night: { claims: { ok: boolean; bid?: number }[] } }) => log.last_night.claims.map((c) => [c.ok, c.bid]);
  assert.deepEqual(claims(ANSWERS.waiver_log_loser), [[false, 30]]);
  assert.notEqual(nightTag(ANSWERS.waiver_log_loser.last_night.claims[0]), '');
  assert.doesNotMatch(nightDetail(ANSWERS.waiver_log_loser.last_night.claims[0]), /undefined|null/);
  assert.deepEqual(claims(ANSWERS.waiver_log_winner), [[true, 31]]);
  for (const name of ['waiver_log_winner', 'waiver_log_host']) {
    const bids = ANSWERS[name].items.map((i: { bid?: number }) => i.bid);
    assert.ok(bids.includes(31), name);
    assert.ok(!bids.includes(30), name);
  }
  assert.ok(!JSON.stringify(ANSWERS.waiver_log_host).includes('"bid":30'));
  assert.deepEqual(ANSWERS.waiver_log_host.last_night.claims, []);
  assert.equal(ANSWERS.waiver_log_stranger.reason, 'league_not_found');
  assert.notEqual(logBid(ANSWERS.waiver_log_host.items.find((i: { bid?: number }) => i.bid === 31)), '');
});

test('on the Daily board only another person can be reported, and the server takes that report', () => {
  const rows = ANSWERS.daily_takeover_board.rows as { is_you: boolean; public_id: string | null; name_hidden: boolean }[];
  assert.equal(rows.map((r) => ({ ...r, username: 'somebody' })).filter(canReportDailyRow).length, rows.filter((r) => !r.is_you).length);
  assert.ok(!rows.some((r) => r.is_you && canReportDailyRow(r)));
  assert.ok(ANSWERS.daily_takeover_board.report_reasons.includes('spam'));
  assert.equal(ANSWERS.daily_report_ok.ok, true);
  assert.equal(ANSWERS.daily_report_own_name.reason, 'not_reportable');
  assert.equal(dailyReasonMessage(ANSWERS.daily_report_own_name.reason, ANSWERS.daily_report_own_name.message), 'That username can not be reported.');
});

test('the trades page tells somebody who is out of the league so, and a stranger still gets "not found"', () => {
  for (const name of ['league_home_removed', 'league_home_handed_to_ai']) {
    const blocked = tradesBlocked(ANSWERS[name]);
    assert.equal(blocked?.title, 'You are not in this league', name);
    assert.equal(blocked?.subtitle, ANSWERS[name].message, name);
    assert.equal(blocked?.gone, true, name);
  }
  assert.equal(tradesBlocked(ANSWERS.league_home_not_member)?.title, 'League not found');
});
