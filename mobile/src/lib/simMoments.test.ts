import assert from 'node:assert/strict';
import { test } from 'node:test';

import { simBannerAnnouncement, simBannerDismissVisible, simBannerEyebrow, simBannerMoreCount, simBannerPush, simBannerRemainingMs, simBannerSwipedUp, simBoardRows, simCelebrationsParse, simCelebrationsSerialize, simPickMomentGrade, simStreakNumber, simWeekStamp, simNoticePush, simNoticeAnnouncement, simNoticeStore } from './simMoments.ts';

test('Celebrations defaults to on', () => {
  assert.equal(simCelebrationsParse(null), true);
  assert.equal(simCelebrationsParse(simCelebrationsSerialize(false)), false);
});

test('pick grade and week stamp', () => {
  assert.equal(simPickMomentGrade(6).letter, 'A-');
  assert.equal(simPickMomentGrade(-80).letter, 'C-');
  const stamp = simWeekStamp({
    your_game: { result: 'win', your_pts: 112.4, opp_pts: 98.1, starters: [{ player: { name: 'Jalen Pruitt' }, pts: 31.4, flag: null }] },
    standings: [{ is_you: true, wins: 4, losses: 2, rank: 3, rank_prev: 5 }],
  });
  assert.equal(stamp?.caption, '4-2, up to 3rd');
  assert.equal(stamp?.note, 'J. Pruitt led you with 31.4');
});

test('streak badge number', () => {
  assert.equal(simStreakNumber({ key: 'win_streak', detail: '5 wins in a row (through week 7).' }), 5);
  assert.equal(simStreakNumber({ key: 'closest_win', detail: 'Won by 0.4' }), null);
});

test('simBoardRows holds back the pick being revealed until it is revealed', () => {
  const board = [{ pick_no: 3 }, { pick_no: 7 }, { pick_no: 12 }, { pick_no: 15 }];
  const current = { pick_no: 15 };
  assert.deepEqual(simBoardRows(board, current, false), [{ pick_no: 12 }, { pick_no: 7 }, { pick_no: 3 }]);
  assert.deepEqual(simBoardRows(board, current, true), [{ pick_no: 15 }, { pick_no: 12 }, { pick_no: 7 }]);
  assert.deepEqual(simBoardRows([{ pick_no: 15 }], current, false), []);
});

const bp = (n: number) => ({ pick_no: n, round: 2, value_over_adp: 6, player: { name: "Ja'Marr Chase", pos: 'WR' } });

test('banner queue: newest first, no duplicates, X clears only the visible one', () => {
  const q = simBannerPush(simBannerPush([], bp(7)), bp(18));
  assert.deepEqual(q.map((x) => x.pick_no), [18, 7]);
  assert.deepEqual(simBannerPush(q, bp(7)).map((x) => x.pick_no), [7, 18]);
  assert.deepEqual(simBannerDismissVisible(q).map((x) => x.pick_no), [7]);
});

test('banner +N more chip only shows when 2 or more are waiting', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(simBannerMoreCount), [0, 0, 0, 2, 3]);
});

test('banner auto-dismiss is 6s after the last arrival and never past 8s total', () => {
  assert.equal(simBannerRemainingMs(0, 0, 0), 6000);
  assert.equal(simBannerRemainingMs(4000, 0, 0), 2000);
  assert.equal(simBannerRemainingMs(5000, 5000, 0), 3000);
  assert.equal(simBannerRemainingMs(9000, 9000, 0), 0);
});

test('banner swipe, eyebrow and announcement', () => {
  assert.equal(simBannerSwipedUp(-39), false);
  assert.equal(simBannerSwipedUp(-40), true);
  assert.equal(simBannerEyebrow({ round: 2, pick_no: 18 }), 'YOUR PICK · RD 2, #18');
  assert.equal(simBannerAnnouncement(bp(18)), 'Your pick, round 2, number 18, J. Chase, wide receiver, grade A minus');
});

const nt = (id: string, title = id) => ({ id, tone: 'warning' as const, title });

test('notice queue: newest first, the same id replaces, pick rules apply', () => {
  const q = simNoticePush(simNoticePush([], nt('a')), nt('b'));
  assert.deepEqual(q.map((x) => x.id), ['b', 'a']);
  assert.deepEqual(simNoticePush(q, nt('a', 'again')).map((x) => x.title), ['again', 'b']);
  assert.deepEqual(simBannerDismissVisible(q).map((x) => x.id), ['a']);
  assert.deepEqual([1, 2, 3, 4].map((len) => simBannerMoreCount(len)), [0, 0, 2, 3]);
  assert.equal(simBannerRemainingMs(5000, 5000, 0), 3000);
});

test('notice announcement is title then line', () => {
  assert.equal(simNoticeAnnouncement({ title: 'Claim lost: J. Chase', line: 'Another team got him first' }), 'Claim lost: J. Chase. Another team got him first');
  assert.equal(simNoticeAnnouncement({ title: 'Your roster is full' }), 'Your roster is full');
});

test('notice store: pushes, notifies, dedupes one id, clears', () => {
  simNoticeStore.clear();
  let calls = 0;
  const off = simNoticeStore.subscribe(() => {
    calls += 1;
  });
  simNoticeStore.push({ tone: 'danger', title: 'Roster is full' });
  simNoticeStore.push({ tone: 'danger', title: 'Roster is full' });
  assert.equal(simNoticeStore.get().length, 2);
  simNoticeStore.push({ id: 'waiver:1', tone: 'success', title: 'Claim won: J. Chase' });
  simNoticeStore.push({ id: 'waiver:1', tone: 'success', title: 'Claim won: J. Chase' });
  assert.equal(simNoticeStore.get().filter((x) => x.id === 'waiver:1').length, 1);
  simNoticeStore.set(simBannerDismissVisible(simNoticeStore.get()));
  assert.equal(simNoticeStore.get().length, 2);
  simNoticeStore.clear();
  assert.equal(simNoticeStore.get().length, 0);
  assert.equal(calls, 6);
  off();
  simNoticeStore.push({ tone: 'muted', title: 'x' });
  assert.equal(calls, 6);
  simNoticeStore.clear();
});
