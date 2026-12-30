import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { SAMPLE_DASHBOARD_ITEMS, SAMPLE_GAME_PLAN } from './sampleLeague.ts';
import { wrappedMoreLabel } from './wrapped.ts';
import { DRAFT_ORDER_SAVE_FAILED } from './commissionerIntegrity.ts';

/** Source-level checks for the app side of the audit 3 fixes (the screens cannot render under node:test). */
const src = (rel: string) => readFileSync(join(import.meta.dirname, '..', rel), 'utf8');

test('Commissioner keeps its last good page on a failed re-read and says a failed rule save', () => {
  const s = src('screens/CommissionerScreen.tsx');
  assert.match(s, /useLastGood\(leagueId, query\.data, query\.isPlaceholderData\)/);
  assert.match(s, /heldBack \? <RefreshFailedStrip/);
  assert.match(s, /setSaveFailed\(true\)/);
  assert.match(s, /DRAFT_ORDER_SAVE_FAILED/);
  assert.match(DRAFT_ORDER_SAVE_FAILED, /Couldn't save the draft order rule/);
});

test('Account: a failed Community Trade Feed read is a row with Try again, never a missing control', () => {
  const s = src('screens/MoreScreen.tsx');
  assert.match(s, /communityReadFailed \? \(/);
  assert.match(s, /setCommunityReadAttempt\(\(n\) => n \+ 1\)/);
  assert.match(s, /\[isGuest, communityReadAttempt\]/);
  assert.doesNotMatch(s, /value="Retry"/);
});

test('Keeper round penalty: the app says when the SAVE failed and only then', () => {
  const s = src('screens/MyTeamScreen.tsx');
  assert.match(s, /setKeeperRoundPenalty\(leagueId, penalty\)\.then\(refresh, \(\) => \{\s*setPenaltyError\(KEEPER_PENALTY_SAVE_FAILED\)/);
  assert.doesNotMatch(s, /\.then\(refresh\)\.catch\(refresh\)/);
});

test('Lesson progress goes through the one saver, which retries and says a failure', () => {
  const s = src('components/friends/LessonView.tsx');
  assert.match(s, /createLessonSaver\(/);
  assert.match(s, /saver\.onPick\(\)/);
  assert.match(s, /LESSON_SAVE_FAILED/);
  assert.doesNotMatch(s, /putLearnProgress\(lesson\.key\)\.catch\(\(\) => undefined\)/);
});

test('Who is shopping: a failed block read shows the quiet strip with Try again', () => {
  const s = src('components/SimTradeMarket.tsx');
  assert.match(s, /blockFailed \? <RefreshFailedStrip/);
  assert.match(s, /setAttempt\(\(n\) => n \+ 1\)/);
});

test('Wrapped best trade shows +N more for the players it cuts', () => {
  const s = src('components/SeasonWrappedDeck.tsx');
  assert.match(s, /wrappedMoreLabel\(body\.trade\.got\.length, 2\)/);
  assert.match(s, /wrappedMoreLabel\(body\.trade\.sent\.length, 2\)/);
  assert.equal(wrappedMoreLabel(4, 2), '+2 more');
  assert.equal(wrappedMoreLabel(2, 2), null);
});

test('Sample league: the Dashboard tab is the Game Plan list', () => {
  assert.deepEqual(SAMPLE_DASHBOARD_ITEMS.map((i) => i.headline), SAMPLE_GAME_PLAN.map((m) => m.headline));
});
