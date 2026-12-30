import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { LeagueSummary } from './simLeagues.ts';
import {
  asReady,
  badgeCountText,
  boardIsEmpty,
  canReportProfile,
  entryAria,
  finishShort,
  finishWord,
  mergeBoard,
  mixHex,
  monthYear,
  moveChip,
  moveLine,
  nextBoardPage,
  nextLeagueAction,
  nextMondayText,
  pinnedYou,
  placeLine,
  pointParts,
  profileHref,
  profileStats,
  rankFromLabel,
  rankToNextLine,
  reportedProfile,
  resultRows,
  resultState,
  resultSubtitle,
  shieldLabel,
  signedPoints,
  sinceText,
  stepChevrons,
  stepFraction,
  visibleBadges,
  type BoardEntry,
  type ProfileBadge,
  type PublicProfile,
  type RankInfo,
} from './simLeagueRanks.ts';

const rank = (points: number, over: Partial<RankInfo> = {}): RankInfo => {
  const floor = Math.floor(points / 100) * 100;
  return { metal: 'Silver', step: 'II', label: 'Silver II', points, step_floor: floor, step_ceiling: floor + 100, to_next: floor + 100 - points, next_label: 'Silver I', top_step: false, ...over };
};
const entry = (place: number, id: string | null, over: Partial<BoardEntry> = {}): BoardEntry => ({ place, public_id: id, team_name: `Team ${place}`, name_hidden: false, rank: rank(300), points: 300, titles: 0, is_you: false, ...over });
const league = (over: Partial<LeagueSummary> = {}): LeagueSummary => ({
  id: 'l1', name: 'Ranked Jan 4', ranked: true, status: 'open', teams: 12, season_days: 17, cadence_hours: 24, people: 7, ai_seats: 5, seats_open: 5,
  opens_at: '2027-01-04T00:00:00Z', starts_at: '2027-01-10T01:00:00Z', game_time_utc: '01:00', is_member: false, team_name: null, name_hidden: false, day: 0, next_due_at: null, ...over,
});

describe('rank wording', () => {
  it('says how far through the step a rank is', () => {
    assert.equal(rankToNextLine(rank(362)), '62 of 100 to Silver I');
    assert.ok(Math.abs(stepFraction(rank(362)) - 0.62) < 1e-9);
    const top = rank(1450, { step: 'I', label: 'Diamond I', step_floor: 1400, step_ceiling: null, to_next: null, next_label: null, top_step: true });
    assert.equal(rankToNextLine(top), '1450 points. Top step.');
    assert.equal(stepFraction(top), 1);
  });
  it('reads before and after inside a step, or across steps', () => {
    assert.equal(moveLine({ before: rank(338), after: rank(362) }), 'Silver II 38 to 62');
    assert.equal(moveLine({ before: rank(290, { label: 'Bronze I' }), after: rank(310) }), 'Bronze I to Silver II');
  });
  it('makes a gain positive and every other change neutral, never red', () => {
    assert.deepEqual(moveChip(24), { text: '+24', tone: 'positive', spoken: 'Up 24 points' });
    assert.deepEqual(moveChip(-12), { text: '-12', tone: 'neutral', spoken: 'Down 12 points' });
    assert.equal(moveChip(0).tone, 'neutral');
    assert.equal(signedPoints(0), '0');
  });
  it('draws one, two or three chevrons for the step', () => {
    assert.equal(stepChevrons('III').length, 1);
    assert.equal(stepChevrons('II').length, 2);
    assert.equal(stepChevrons('I').length, 3);
    assert.equal(shieldLabel({ label: 'Gold I' }), 'Gold I rank');
  });
  it('reads a metal and step from a label, mixes colours and names the place', () => {
    assert.deepEqual(rankFromLabel('Silver II'), { metal: 'Silver', step: 'II', label: 'Silver II' });
    assert.equal(rankFromLabel('Top rank'), null);
    assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
    assert.equal(placeLine({ season: 214, all_time: null }), 'Place 214 this season');
    assert.equal(placeLine({ season: null, all_time: null }), '');
  });
});

describe('the season result', () => {
  const grade = { letter: 'A-', rows: [{ key: 'record', label: 'Record', letter: 'A', text: 'Finished 11-3.' }, { key: 'trades', label: 'Trades', letter: null, text: 'Made 2 trades with AI GMs.' }] };
  it('tells none, pending and ready apart', () => {
    assert.equal(resultState(null), 'none');
    assert.equal(resultState({ ready: false }), 'pending');
    const ready = { ready: true as const, grade, points: { record: 12, playoffs: 8, draft: 4, total: 24, autopilot: false, reason: '' }, rank: { before: rank(338), after: rank(362), points_change: 24, moved: 'same' as const }, finish: 'runner_up', record: { wins: 11, losses: 3, ties: 0 } };
    assert.equal(resultState(ready), 'ready');
    assert.equal(asReady(ready), ready);
    assert.equal(asReady({ ready: false }), null);
    assert.equal(resultSubtitle(ready), '11-3, runner-up');
    assert.deepEqual(pointParts(ready.points).map((p) => p.text), ['+12', '+8', '+4']);
  });
  it('keeps the Trades row only when the server sent it, and words every finish', () => {
    assert.deepEqual(resultRows(grade).map((r) => r.key), ['record', 'trades']);
    assert.deepEqual(resultRows({ letter: 'B', rows: [grade.rows[0]] }).map((r) => r.key), ['record']);
    assert.equal(finishWord('champion'), 'champion');
    assert.equal(finishWord('semifinal'), 'semifinalist');
    assert.equal(finishWord('lost_round_1'), 'made the playoffs');
    assert.equal(finishWord('missed'), 'missed the playoffs');
  });
});

describe('the next league', () => {
  const now = Date.parse('2027-01-05T15:00:00Z');
  it('offers to join while sign-up is open, else gives a date', () => {
    assert.deepEqual(nextLeagueAction([league()], now), { kind: 'join', id: 'l1', name: 'Ranked Jan 4' });
    assert.equal(nextLeagueAction([league({ seats_open: 0 })], now, 'en-US', 'UTC').kind, 'date');
    assert.deepEqual(nextLeagueAction([], now, 'en-US', 'UTC'), { kind: 'date', text: 'The next league opens for sign-up Mon, Jan 11.' });
  });
  it('finds the next Monday, never today', () => {
    assert.equal(nextMondayText(Date.parse('2027-01-04T12:00:00Z'), 'en-US', 'UTC'), 'Mon, Jan 11');
    assert.equal(nextMondayText(Date.parse('2027-01-10T12:00:00Z'), 'en-US', 'UTC'), 'Mon, Jan 11');
  });
});

describe('the leaderboard', () => {
  it('pages from what the answer says and never doubles a person', () => {
    assert.equal(nextBoardPage({ page: 1, pages: 3 }), 2);
    assert.equal(nextBoardPage({ page: 3, pages: 3 }), null);
    assert.deepEqual(mergeBoard([entry(1, 'a'), entry(2, 'b')], [entry(2, 'b'), entry(3, 'c')]).map((e) => e.public_id), ['a', 'b', 'c']);
  });
  it('pins the own row only when it is not already in the list', () => {
    const you = entry(214, 'me', { is_you: true });
    assert.equal(pinnedYou([entry(1, 'a')], you), you);
    assert.equal(pinnedYou([entry(1, 'a'), entry(2, 'me', { is_you: true })], you), null);
    assert.equal(pinnedYou([entry(1, 'a')], null), null);
  });
  it('knows an empty board, reads a row aloud and builds the address from the opaque id only', () => {
    assert.equal(boardIsEmpty({ entries: [], you: null }), true);
    assert.equal(boardIsEmpty({ entries: [], you: entry(1, 'me') }), false);
    assert.equal(entryAria(entry(3, 'a', { is_you: true })), '3. Team 3 (you), Silver II, 300 points');
    assert.equal(profileHref('ab 12'), '/sim-leagues/profile/ab%2012');
  });
});

describe('the profile', () => {
  const badge = (n: number): ProfileBadge => ({ kind: 'champion', label: `Badge ${n}`, date: '2026-12-07', league: 'L' });
  const profile = (over: Partial<PublicProfile> = {}): PublicProfile => ({
    public_id: 'abc', team_name: 'Team', name_hidden: false, is_you: false, member_since: '2026-11', leagues_finished: 9, titles: 1,
    best_finish: { result: 'champion', label: 'Champion' }, best_grade: 'A', rank: rank(300), peak_rank: rank(300), badges: [], report: { already_reported: false }, ...over,
  });
  it('writes months from the text and shows the four numbers', () => {
    assert.equal(monthYear('2026-11'), 'Nov 2026');
    assert.equal(monthYear('2026-12-07'), 'Dec 2026');
    assert.equal(monthYear('nope'), '');
    assert.equal(sinceText('2026-11'), 'since Nov 2026');
    assert.deepEqual(profileStats(profile()).map((s) => `${s.label}:${s.value}`), ['Leagues:9', 'Titles:1', 'Best finish:Champion', 'Best grade:A']);
    assert.deepEqual(profileStats(profile({ best_grade: null, best_finish: { result: 'missed', label: 'x' } })).slice(2).map((s) => s.value), ['None yet', 'None yet']);
    assert.equal(finishShort('lost_round_2'), 'Playoffs');
  });
  it('previews four badges until expanded', () => {
    const all = [1, 2, 3, 4, 5, 6].map(badge);
    assert.equal(visibleBadges(all, false).length, 4);
    assert.equal(visibleBadges(all, true).length, 6);
    assert.equal(badgeCountText(4), '4 earned');
  });
  it("offers a report only on another person's visible name not yet reported", () => {
    assert.equal(canReportProfile(profile()), true);
    assert.equal(canReportProfile(profile({ is_you: true, report: null })), false);
    assert.equal(canReportProfile(profile({ name_hidden: true })), false);
    assert.equal(canReportProfile(profile({ report: { already_reported: true } })), false);
    assert.equal(reportedProfile(profile({ report: { already_reported: true } })), true);
    assert.equal(reportedProfile(profile()), false);
  });
});
