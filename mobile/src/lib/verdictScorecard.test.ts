import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';

import { SCORECARD_COPY, dateRangeLine, rowLine, scorecardSummary, shortDate, visibleRows, type VerdictScorecard } from './verdictScorecard.ts';
import { REPORT_COPY, attachedLine, canSendReport, reportBody } from './reportProblem.ts';

function body(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8').split('\n').filter((line) => !/twin:/i.test(line)).join('\n');
}

test('web and app share byte-identical scorecard and report modules', () => {
  for (const name of ['verdictScorecard', 'reportProblem', 'useVerdictScorecard']) {
    assert.equal(body(`src/lib/${name}.ts`), body(`../web-next/src/lib/${name}.ts`), name);
  }
});

const row = (over: Partial<VerdictScorecard['types'][number]>) => ({
  kind: 'start_sit', label: 'Start or sit', n: 7, right: 5, wrong: 2, even: 0, hit_rate: 5 / 7, reliability: 'early' as const,
  first_date: '2026-09-01', last_date: '2026-11-01', ...over,
});

test('a rate shows only with a hit rate; small samples read too early', () => {
  assert.equal(rowLine(row({})), '5 of 7 right (71%)');
  assert.equal(rowLine(row({ n: 4, right: 4, wrong: 0, hit_rate: null })), '4 graded, too early for a rate');
  assert.equal(rowLine(row({ n: 0, hit_rate: null })), 'None graded yet');
});

test('summary, dates and visible rows', () => {
  const card: VerdictScorecard = {
    ok: true, min_sample: 5,
    overall: { n: 11, right: 5, wrong: 2, hit_rate: 5 / 7, reliability: 'early', first_date: '2026-09-01', last_date: '2026-11-01' },
    types: [row({}), row({ kind: 'trade_idea', n: 0 })],
  };
  assert.deepEqual(scorecardSummary(card), ['71% right', '11 graded']);
  assert.equal(visibleRows(card).length, 1);
  assert.equal(dateRangeLine('2026-09-01', '2026-11-01'), 'Graded calls from Sep 1, 2026 to Nov 1, 2026');
  assert.equal(shortDate('nope'), null);
  assert.deepEqual(scorecardSummary({ ...card, overall: { ...card.overall, n: 0, hit_rate: null } }), ['No graded calls yet']);
});

test('report helpers validate and attach context; copy has no dashes or hype', () => {
  assert.equal(canSendReport('  ab '), false);
  assert.equal(canSendReport('it broke'), true);
  const ctx = { screen: 'trade_history', platform: 'ios' as const, build: '1.2.3' };
  assert.equal(attachedLine(ctx), 'Sent with your note: trade history, ios 1.2.3');
  assert.deepEqual(reportBody('broken', ' hi there ', ctx), { category: 'broken', message: 'hi there', screen: 'trade_history', platform: 'ios', app_build: '1.2.3' });
  assert.doesNotMatch(JSON.stringify([SCORECARD_COPY, REPORT_COPY]), /—|–|revolutionary|game-changing|unlock/i);
});
