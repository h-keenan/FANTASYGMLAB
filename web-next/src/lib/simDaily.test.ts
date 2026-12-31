// @vitest-environment node
import assert from "node:assert/strict";
import { describe, it } from "vitest";

import {
  DAILY_NEW_DAY,
  asDaily,
  boardClosesLine,
  cardTimeLeft,
  dailyAction,
  dailyStartWords,
  draftPreviewLine,
  draftSeatText,
  isDraftDay,
  dailyBoardIsEmpty,
  dailyCardKind,
  dailyDueAt,
  dailyEntryFor,
  dailyMainLabel,
  dailyRankMove,
  dailyReasonMessage,
  dailyResultLine,
  dailyResultState,
  dailyNeedsUsername,
  canReportDailyRow,
  dailyRowAria,
  dailyRowName,
  dailyRowKey,
  dailyRowSubtitle,
  dayRolledOver,
  mergeDailyRows,
  nextDailyPage,
  pinnedDailyYou,
  pointsScoredText,
  startDailySeason,
  streakText,
  timeLeftText,
  yesterdayOpen,
  type DailyTodayResponse,
} from "./simDaily.ts";
import {
  DAILY_FIXTURE_NOW as NOW,
  DAILY_GAME_ID,
  TODAY_DAY,
  YESTERDAY_GAME_ID,
  boardRow,
  dailyAbandoned,
  dailyBoard,
  dailyBoardEmpty,
  dailyBoardPageOne,
  dailyBoardPageTwo,
  dailyBoardYesterday,
  dailyDraftDay,
  dailyDraftFinished,
  dailyDraftPlaying,
  dailyDraftRoom,
  dailyFinished,
  dailyFinishedLate,
  dailyFinishedLoss,
  dailyFinishedPending,
  dailyNotStarted,
  dailyPlaying,
  dailyRescue,
  dailyStarting,
  dailyWithYesterday,
} from "./simDailyFixtures.ts";
import { profileDailyStats, profileStats, finishShort, reportedProfile, type PublicProfile } from "./simLeagueRanks.ts";

const must = (res: DailyTodayResponse) => {
  const t = asDaily(res);
  if (!t) throw new Error('fixture is not a day');
  return t;
};
const ok = (res: DailyTodayResponse): Promise<DailyTodayResponse> => Promise.resolve(res);

describe('the daily answer', () => {
  it('reads a day and refuses an answer with parts missing', () => {
    assert.equal(asDaily(dailyNotStarted)?.theme.title, 'The Quarterback Room');
    assert.equal(asDaily({ ok: false, reason: 'sim_busy' }), null);
    assert.equal(asDaily({ ok: true, reason: '' }), null);
    assert.equal(asDaily(null), null);
  });
  it('knows when the day on screen is over and when to read again', () => {
    assert.equal(dayRolledOver(TODAY_DAY, NOW), false);
    assert.equal(dayRolledOver(TODAY_DAY, Date.parse(TODAY_DAY.next_opens_at)), true);
    assert.equal(dailyDueAt(dailyNotStarted), TODAY_DAY.next_opens_at);
    assert.equal(dailyDueAt(null), null);
  });
  it('writes plain reasons', () => {
    assert.equal(dailyReasonMessage('sim_busy'), 'Busy right now. Try again.');
    assert.equal(dailyReasonMessage('other', 'Pick a shorter name.'), 'Pick a shorter name.');
    assert.equal(dailyReasonMessage('other', 'Request failed (500)'), 'Could not load the Daily Season. Try again.');
  });
});

describe('the card', () => {
  it('has one main button for each state', () => {
    assert.deepEqual(
      [dailyNotStarted, dailyPlaying, dailyStarting, dailyFinished, dailyAbandoned].map((r) => dailyMainLabel(dailyCardKind(must(r).you))),
      ["Play today's season", 'Continue', 'Continue', 'See the leaderboard', null],
    );
    assert.deepEqual(['start', 'continue', 'finished', 'used'].map((k) => dailyAction(k as never)), ['sheet', 'open', 'board', 'none']);
  });
  it('shows a streak only from one day', () => {
    assert.equal(streakText(0), '');
    assert.equal(streakText(null), '');
    assert.equal(streakText(1), '1 day streak');
    assert.equal(streakText(4), '4 day streak');
  });
  it('counts the time left from counts_until and says nothing once it is closed', () => {
    assert.equal(timeLeftText(TODAY_DAY.counts_until, NOW), '33h 0m left to be ranked');
    assert.equal(timeLeftText(TODAY_DAY.counts_until, Date.parse(TODAY_DAY.counts_until) - 30_000), 'Under a minute left to be ranked');
    assert.equal(timeLeftText(TODAY_DAY.counts_until, Date.parse(TODAY_DAY.counts_until)), '');
    assert.equal(timeLeftText('nope', NOW), '');
    assert.equal(cardTimeLeft(must(dailyPlaying), NOW), '33h 0m left to be ranked');
    assert.equal(cardTimeLeft(must(dailyNotStarted), NOW), '33h 0m left to be ranked');
    assert.equal(cardTimeLeft(must(dailyFinished), NOW), '');
    assert.equal(cardTimeLeft(must(dailyAbandoned), NOW), '');
  });
  it('offers yesterday only while it is unfinished and can still count', () => {
    assert.deepEqual(yesterdayOpen(must(dailyWithYesterday), NOW), { gameId: YESTERDAY_GAME_ID, left: '9h 0m left to be ranked' });
    assert.equal(yesterdayOpen(must(dailyWithYesterday), Date.parse('2027-01-06T00:00:00Z')), null);
    assert.equal(yesterdayOpen(must(dailyNotStarted), NOW), null);
    const done = must(dailyWithYesterday);
    assert.equal(yesterdayOpen({ yesterday: done.yesterday && { ...done.yesterday, you: { ...done.yesterday.you, status: 'finished' } } }, NOW), null);
  });
  it('has a theme and a mode for takeover and rescue', () => {
    assert.equal(must(dailyNotStarted).mode.label, 'Takeover');
    assert.equal(must(dailyRescue).mode.label, 'Rescue');
  });
});

describe('the finished result', () => {
  it('is ready, pending, unranked or none', () => {
    assert.equal(dailyResultState(must(dailyFinished).you, must(dailyFinished).scoring), 'ready');
    assert.equal(dailyResultState(must(dailyFinishedPending).you, must(dailyFinishedPending).scoring), 'pending');
    assert.equal(dailyResultState(must(dailyFinishedLate).you, must(dailyFinishedLate).scoring), 'unranked');
    assert.equal(dailyResultState(must(dailyPlaying).you, must(dailyPlaying).scoring), 'none');
    assert.equal(dailyResultState(must(dailyFinishedLoss).you, must(dailyFinishedLoss).scoring), 'ready');
  });
  it('says how far it got and the record', () => {
    assert.equal(dailyResultLine(must(dailyFinished).you.result!), '12-5, Champion');
    assert.equal(dailyResultLine({ wins: 8, losses: 8, ties: 1, finish_label: 'Semifinal' }), '8-8-1, Semifinal');
    assert.equal(pointsScoredText(2214.6), '2,214.6');
    assert.equal(pointsScoredText(2000), '2,000');
  });
  it('gives the rank move only when it is written, and a loss is a plain number', () => {
    const move = dailyRankMove(must(dailyFinished).you.result!);
    assert.equal(move?.change, 10);
    assert.equal(move?.after.points, 250);
    assert.equal(dailyRankMove(must(dailyFinishedPending).you.result!), null);
    assert.equal(dailyRankMove(must(dailyFinishedLoss).you.result!)?.change, -3);
  });
  it('finds which day a game was', () => {
    assert.equal(dailyEntryFor(must(dailyFinished), DAILY_GAME_ID)?.which, 'today');
    assert.equal(dailyEntryFor(must(dailyWithYesterday), YESTERDAY_GAME_ID)?.which, 'yesterday');
    assert.equal(dailyEntryFor(must(dailyFinished), 'old-game'), null);
  });
});

describe('starting', () => {
  const shown = TODAY_DAY;
  it('opens the game the server names', async () => {
    const out = await startDailySeason({ shown, nowMs: NOW, start: () => ok({ ...dailyPlaying, created: true }), read: () => ok(dailyPlaying) });
    assert.equal(out.kind, 'open');
    if (out.kind === 'open') {
      assert.equal(out.gameId, DAILY_GAME_ID);
    }
  });
  it('ends in the same game for a double tap, a second device and a retry', async () => {
    let calls = 0;
    const start = () => {
      calls += 1;
      return ok(dailyPlaying);
    };
    const outs = await Promise.all([1, 2, 3].map(() => startDailySeason({ shown, nowMs: NOW, start, read: () => ok(dailyPlaying) })));
    assert.deepEqual(outs.map((o) => (o.kind === 'open' ? o.gameId : o.kind)), [DAILY_GAME_ID, DAILY_GAME_ID, DAILY_GAME_ID]);
    assert.equal(calls, 3);
    let n = 0;
    const flaky = () => (n++ === 0 ? Promise.reject(Object.assign(new Error('Failed to fetch'), { name: 'TypeError' })) : ok(dailyPlaying));
    const first = await startDailySeason({ shown, nowMs: NOW, start: flaky, read: () => ok(dailyPlaying) });
    assert.equal(first.kind, 'error');
    const retry = await startDailySeason({ shown, nowMs: NOW, start: flaky, read: () => ok(dailyPlaying) });
    assert.equal(retry.kind === 'open' && retry.gameId, DAILY_GAME_ID);
  });
  it('reads again instead of starting when the day on screen is over', async () => {
    let started = 0;
    const out = await startDailySeason({
      shown, nowMs: Date.parse(shown.next_opens_at) + 1000,
      start: () => { started += 1; return ok(dailyPlaying); }, read: () => ok(dailyNotStarted),
    });
    assert.equal(started, 0);
    assert.equal(out.kind, 'moved');
    assert.ok(DAILY_NEW_DAY.length > 0 && !DAILY_NEW_DAY.includes('—'));
  });
  it('shows the new day when the answer is for another day', async () => {
    const next = { ...dailyPlaying, day: { ...TODAY_DAY, day_key: '2027-01-06' } };
    const out = await startDailySeason({ shown, nowMs: NOW, start: () => ok(next), read: () => ok(next) });
    assert.equal(out.kind, 'moved');
  });
  it('says why when the server refuses, and hides on a 404', async () => {
    const refused = await startDailySeason({ shown, nowMs: NOW, start: () => ok({ ok: false, reason: 'sim_busy' }), read: () => ok(dailyNotStarted) });
    assert.deepEqual(refused, { kind: 'error', message: 'Busy right now. Try again.' });
    const bad = await startDailySeason({ shown, nowMs: NOW, start: () => Promise.reject(Object.assign(new Error('That name is not allowed.'), { status: 422 })), read: () => ok(dailyNotStarted) });
    assert.deepEqual(bad, { kind: 'error', message: 'That name is not allowed.' });
    const off = await startDailySeason({ shown, nowMs: NOW, start: () => Promise.reject(Object.assign(new Error('Not found'), { status: 404 })), read: () => ok(dailyNotStarted) });
    assert.deepEqual(off, { kind: 'off' });
    const noGame = await startDailySeason({ shown, nowMs: NOW, start: () => ok(dailyNotStarted), read: () => ok(dailyNotStarted) });
    assert.equal(noGame.kind, 'error');
  });
});

describe('the leaderboard', () => {
  it('pages, merges without doubling and pins your own place', () => {
    assert.equal(nextDailyPage(dailyBoardPageOne), 2);
    assert.equal(nextDailyPage(dailyBoardPageTwo), null);
    const merged = mergeDailyRows(dailyBoardPageOne.rows!, [...dailyBoardPageOne.rows!.slice(20), ...dailyBoardPageTwo.rows!]);
    assert.equal(merged.length, 40);
    assert.equal(new Set(merged.map(dailyRowKey)).size, 40);
    assert.equal(pinnedDailyYou(dailyBoardPageOne.rows!, dailyBoardPageOne.you)?.place, 31);
    assert.equal(pinnedDailyYou(dailyBoard().rows!, dailyBoard().you), null);
    assert.equal(pinnedDailyYou([], null), null);
  });
  it('writes the row words and the empty state', () => {
    const row = boardRow(1, { is_you: true });
    assert.equal(dailyRowSubtitle(row), 'You · Champion · 14-3');
    assert.match(dailyRowAria(row), /^1\. @pike_owl \(you\), Champion, 14-3, 2,268.5 points$/);
    assert.equal(dailyBoardIsEmpty(dailyBoardEmpty), true);
    assert.equal(dailyBoardIsEmpty(dailyBoard()), false);
    assert.equal(dailyBoardYesterday.rows![1].name_hidden, true);
  });
  it('names people by username only, and offers one to a person who has none', () => {
    assert.equal(dailyRowName({ username: 'river_cat' }), '@river_cat');
    assert.equal(dailyRowName({}), 'Player');
    assert.equal(dailyRowName({ username: 'Player' }), 'Player'); // hidden for you: no @ in front
    const mine = boardRow(31, { is_you: true, username: undefined });
    assert.equal(dailyNeedsUsername({ rows: [boardRow(1)], you: mine }), true);
    assert.equal(dailyNeedsUsername({ rows: [mine], you: null }), true);
    assert.equal(dailyNeedsUsername(dailyBoard()), false);
    assert.equal(dailyNeedsUsername({ rows: [boardRow(1, { username: undefined })], you: null }), false);
  });
  it('lets you report a username, never yourself or somebody without one', () => {
    assert.equal(canReportDailyRow(boardRow(1)), true);
    assert.equal(canReportDailyRow(boardRow(1, { is_you: true })), false);
    assert.equal(canReportDailyRow(boardRow(1, { username: undefined })), false);
    assert.equal(canReportDailyRow(boardRow(1, { username: 'Player' })), false);
    assert.equal(canReportDailyRow(boardRow(1, { public_id: null })), false);
  });
  it('says when ranking closes in the zone of the person', () => {
    assert.equal(boardClosesLine(TODAY_DAY.counts_until, NOW, 'en-US', 'UTC'), 'Ranking closes Thu, Jan 7 at 12:00 AM UTC.');
    assert.equal(boardClosesLine(TODAY_DAY.counts_until, NOW, 'en-US', 'America/Chicago'), 'Ranking closes Wed, Jan 6 at 6:00 PM CST.');
    assert.equal(boardClosesLine(TODAY_DAY.counts_until, Date.parse(TODAY_DAY.counts_until) + 1, 'en-US', 'UTC'), 'Ranking has closed.');
    assert.equal(boardClosesLine(null, NOW), '');
  });
});

describe('the profile of a person with only Daily Seasons', () => {
  const base = (over: Partial<PublicProfile> = {}): PublicProfile => ({
    public_id: 'abc', team_name: 'Team', name_hidden: false, is_you: false, member_since: '2027-01', leagues_finished: 0, titles: 0,
    best_finish: null, best_grade: null, daily_finished: 3, daily_titles: 1,
    rank: { metal: 'Bronze', step: 'III', label: 'Bronze III', points: 0, step_floor: 0, step_ceiling: 100, to_next: 100, next_label: 'Bronze II', top_step: false },
    peak_rank: { metal: 'Bronze', step: 'III', label: 'Bronze III', points: 0, step_floor: 0, step_ceiling: 100, to_next: 100, next_label: 'Bronze II', top_step: false },
    badges: [], report: { already_reported: false }, ...over,
  });
  it('says None yet instead of failing', () => {
    assert.equal(finishShort(null), 'None yet');
    assert.deepEqual(profileStats(base()).slice(2).map((s) => s.value), ['None yet', 'None yet']);
  });
  it('shows Daily Seasons played and daily titles only when there are any', () => {
    assert.deepEqual(profileDailyStats(base()).map((s) => `${s.label}:${s.value}`), ['Daily Seasons:3', 'Daily titles:1']);
    assert.deepEqual(profileDailyStats(base({ daily_finished: 0 })), []);
    assert.deepEqual(profileDailyStats({}), []);
  });
  it('knows a name you reported even though it now reads Hidden name', () => {
    assert.equal(reportedProfile(base({ name_hidden: true, team_name: 'Hidden name', report: { already_reported: true } })), true);
    assert.equal(reportedProfile(base({ name_hidden: true, report: { already_reported: false } })), false);
    assert.equal(reportedProfile(base({ is_you: true, report: null })), false);
  });
});

describe('the words', () => {
  it('has no em dash', async () => {
    const lib = await import("./simDaily.ts");
    const text = Object.values(lib as Record<string, unknown>).filter((v) => typeof v === 'string').join(' ');
    assert.ok(!text.includes('—'));
  });
});

describe('Draft day', () => {
  it('shows the seat and the rounds instead of a strength, and says it is a draft', () => {
    const today = must(dailyDraftDay);
    assert.equal(isDraftDay(today.mode), true);
    assert.equal(isDraftDay(must(dailyNotStarted).mode), false);
    assert.equal(draftSeatText(today.theme.seat), 'You pick 5th of 12');
    assert.equal(draftPreviewLine(today.theme), 'You pick 5th of 12 \u00b7 14 rounds');
    assert.equal(draftSeatText(undefined), '');
    assert.equal(draftPreviewLine(must(dailyNotStarted).theme), '');
    assert.equal(today.theme.strength, undefined);
    assert.ok(!/strong|weak/i.test(`${today.theme.title} ${today.theme.description}`));
    assert.deepEqual([1, 2, 3, 11, 12].map((n) => draftSeatText({ pick: n, teams: 12, rounds: 14 })), ['You pick 1st of 12', 'You pick 2nd of 12', 'You pick 3rd of 12', 'You pick 11th of 12', 'You pick 12th of 12']);
  });
  it('has its own words on the button and the start sheet, and the others keep theirs', () => {
    assert.equal(dailyMainLabel('start', must(dailyDraftDay).mode), "Start today's draft");
    assert.equal(dailyMainLabel('continue', must(dailyDraftPlaying).mode), 'Continue');
    assert.equal(dailyMainLabel('finished', must(dailyDraftFinished).mode), 'See the leaderboard');
    assert.equal(dailyMainLabel('start', must(dailyRescue).mode), "Play today's season");
    assert.equal(dailyMainLabel('start'), "Play today's season");
    assert.equal(dailyStartWords(must(dailyDraftDay).mode).button, 'Start the draft');
    assert.equal(dailyStartWords(must(dailyNotStarted).mode).button, 'Start the season');
    assert.ok(dailyStartWords(must(dailyDraftDay).mode).note.includes('cannot be undone'));
  });
  it('plays through the same card, start and result helpers as every mode', () => {
    assert.equal(dailyCardKind(must(dailyDraftPlaying).you), 'continue');
    assert.equal(dailyResultState(must(dailyDraftFinished).you, must(dailyDraftFinished).scoring), 'ready');
    assert.equal(dailyResultLine(must(dailyDraftFinished).you.result!), '9-5, Semifinal');
    assert.equal(dailyBoardIsEmpty(dailyBoard()), false);
  });
  it('the draft room fixture is a Daily game with no pick clock and your seat on the clock', () => {
    const room = dailyDraftRoom;
    assert.equal(room.game?.daily, true);
    assert.equal(room.draft?.clock, null);
    assert.equal(room.draft?.on_the_clock?.is_you, true);
    assert.equal(room.draft?.pick_no, must(dailyDraftDay).theme.seat?.pick);
    assert.equal(room.draft?.picks?.length, (room.draft?.pick_no ?? 0) - 1);
  });
});
