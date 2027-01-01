// Run with: node --experimental-strip-types --test src/lib/displayFormat.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { communityVerdictDetail } from './communityTrades.ts';
import { clockFromStamp, formatSigned, plural, winChancePercent } from './displayFormat.ts';
import { formatDelta } from './gamesPresentation.ts';
import { idpRowSummary } from './idpPresentation.ts';
import { winPercent } from './matchupPlanner.ts';
import { matchupHeroView } from './matchupView.ts';
import { vsAvgLine } from './playoffSosView.ts';

test('a signed change never shows -0 or +0.0', () => {
  assert.equal(formatSigned(4.24), '+4.2');
  assert.equal(formatSigned(-1), '-1.0');
  assert.equal(formatSigned(-0.03), '0.0');
  assert.equal(formatSigned(-0.4, 0), '0');
  assert.equal(formatSigned(0.3, 0), '0');
  assert.equal(formatDelta(-0.03), '0.0');
});

test('a count reads singular for exactly one', () => {
  assert.equal(plural(1, 'pick'), '1 pick');
  assert.equal(plural(0, 'pick'), '0 picks');
  assert.equal(plural(1, 'person entered', 'people entered'), '1 person entered');
});

test('a game still to play stays between 1% and 99%; a finished one shows the real number', () => {
  assert.equal(winChancePercent(0.996), 99);
  assert.equal(winChancePercent(0.004), 1);
  assert.equal(winChancePercent(1, true), 100);
  assert.equal(winChancePercent(0, true), 0);
  assert.equal(winChancePercent(null), null);
});

test('the matchup hero, planner, SOS line, IDP row and community line use them', () => {
  const hero = (winProbability: number, gameState: string) =>
    matchupHeroView({ myProjected: 100, opponentProjected: 90, winProbability, gameState, bestGain: null } as never).winChance;
  assert.equal(hero(0.996, 'pre'), 'Win chance 99%');
  assert.equal(hero(1, 'final'), 'Win chance 100%');
  assert.equal(winPercent({ available: true, probability: 0.999 } as never), 99);
  assert.equal(vsAvgLine(-0.02), '0.0% vs avg');
  assert.equal(idpRowSummary({ stats: [{ key: 'idp_por', value: -0.01 }] } as never).pointsOverReplacement, '0.0');
  assert.equal(
    communityVerdictDetail({ production: { avg_net_per_week: -0.02 }, value: { net_delta_pct: -0.4 } }),
    '0.0 PPR pts/wk edge since the trade · 0% value trend edge',
  );
});

test('clockFromStamp turns the server stamp into a clock time, never a raw date', () => {
  const out = clockFromStamp('2027-01-01 15:18:21 UTC');
  assert.match(out, /^\d{1,2}:\d{2} (AM|PM)$/);
  assert.equal(clockFromStamp('2027-01-01T15:18:21.048Z'), out);
  assert.equal(clockFromStamp('soon'), 'soon');
  assert.equal(clockFromStamp(null), '');
});
