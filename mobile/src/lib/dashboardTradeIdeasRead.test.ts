import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

import { buildTodayOverview } from './todayOverview.ts';

const src = readFileSync(join(import.meta.dirname, '../screens/DashboardScreen.tsx'), 'utf8');

test('Today passes the trade read state, so a failed read never says nothing is worth sending', () => {
  assert.match(src, /ideasLoading: tradeIdeasLoading, ideasFailed: tradeIdeasFailed/);
  assert.match(src, /tradeIdeasDeferred && dashboardQuery\.fetchStatus === 'fetching'/);
});

test('the overview row says it could not check when the trade read failed', () => {
  const rows = buildTodayOverview({
    unavailable: null,
    lineup: { known: true, unavailableReason: '', swaps: [], openSlots: 0, roster: null },
    waiver: { decision: null, bid: null, verdict: null, steal: null, board: null, readState: 'ready' },
    trade: { idea: null, ideasLoading: false, ideasFailed: true, tradeWindow: null },
    news: { items: [], unavailableReason: null, nowMs: 0 },
    nextWeek: { currentWeek: null, byes: [] },
    playoffs: { standing: null, teamRank: null },
    decisions: [],
  } as never).rows;
  const trades = rows.find((r) => r.key === 'trades');
  assert.match(JSON.stringify(trades), /Couldn't check trade ideas/);
  assert.doesNotMatch(JSON.stringify(trades), /Nothing worth sending/);
});
