// Run with: node --experimental-strip-types --test src/lib/simPresentation.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isSimOffError,
  simFactorImpact,
  simFactorKindLabel,
  simFactorsIntro,
  simFormatPercent,
  simFormatPointsSwing,
  simGate,
  simHeadline,
  simNoteMessages,
  simOddsTone,
  simOrdinal,
  simReasonIsProblem,
  simReasonMessage,
  simReasonNeedsTeamPick,
  simScopeLine,
  simTeamChoiceKey,
  type SimForecast,
} from './simPresentation.ts';

function forecast(overrides: Partial<SimForecast> = {}): SimForecast {
  return {
    samples: 80,
    start_week: 10,
    regular_season_end: 14,
    weeks_remaining: 5,
    team: { team_id: '1', name: 'Mine' },
    current: { wins: 5, losses: 4, ties: 0 },
    odds: { playoffs: 0.62, title: 0.09, playoff_spots: 6 },
    record: { wins: 9, losses: 5, projected: '9-5', games: 14 },
    finish: { median: 4, teams: 12 },
    swing_factors: [],
    ...overrides,
  };
}

test('gate: Pro upsell, unavailable, and ready', () => {
  assert.deepEqual(simGate({ ok: true, reason: 'premium_required', is_premium: false, upsell: { title: 't', body: 'b' } }), {
    kind: 'premium',
    upsell: { title: 't', body: 'b' },
  });
  assert.equal(simGate(null).kind, 'unavailable');
  assert.equal(simGate({ ok: true, enabled: false }).kind, 'unavailable');
  assert.equal(simGate({ ok: true, reason: '', is_premium: true }).kind, 'ready');
});

test('a 404 means the forecast is not switched on', () => {
  assert.equal(isSimOffError({ status: 404 }), true);
  assert.equal(isSimOffError({ status: 500 }), false);
  assert.equal(isSimOffError(null), false);
});

test('reason codes get customer-safe copy; success is empty', () => {
  assert.equal(simReasonMessage(''), '');
  assert.match(simReasonMessage('season_complete'), /regular season is over/);
  assert.match(simReasonMessage('who_knows'), /could not build/);
});

test('notes become plain caveats and unknown ones are dropped', () => {
  assert.deepEqual(simNoteMessages(['bye_weeks_unavailable', 'schedule_estimated_weeks:9,10', 'mystery']), [
    'Bye weeks could not be loaded, so no player is on bye.',
    'The schedule for weeks 9,10 is estimated.',
  ]);
});

test('percent never shows a false 0% or 100%', () => {
  assert.equal(simFormatPercent(0.004), '<1%');
  assert.equal(simFormatPercent(0.996), '>99%');
  assert.equal(simFormatPercent(0.62), '62%');
  assert.equal(simFormatPercent(0), '0%');
  assert.equal(simFormatPercent(undefined), '-');
});

test('odds tone follows how comfortable the position is', () => {
  assert.equal(simOddsTone(0.8), 'success');
  assert.equal(simOddsTone(0.4), 'accent');
  assert.equal(simOddsTone(0.2), 'warning');
  assert.equal(simOddsTone(0.02), 'warning'); // never red
});

test('ordinals, ranges and swings read naturally', () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(simOrdinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd']);
  assert.equal(simFormatPointsSwing(0.153), '+15 pts');
  assert.equal(simFormatPointsSwing(-0.04), '-4 pts');
});

test('headline matches the playoff odds band', () => {
  assert.match(simHeadline(forecast({ odds: { playoffs: 0.95, title: 0.2, playoff_spots: 6 } })), /near lock/);
  assert.match(simHeadline(forecast()), /good shape.*62%/);
  assert.match(simHeadline(forecast({ odds: { playoffs: 0.4, title: 0.04, playoff_spots: 6 } })), /coin flip/);
  assert.match(simHeadline(forecast({ odds: { playoffs: 0.15, title: 0, playoff_spots: 6 } })), /outside looking in/);
  assert.match(simHeadline(forecast({ odds: { playoffs: 0.02, title: 0, playoff_spots: 6 } })), /long shot/);
});

test('scope line always says as-of, current rosters and rest of season', () => {
  const line = simScopeLine(forecast(), 'remaining', '2026-11-12T12:00:00+00:00');
  assert.match(line, /As of Nov 1[12]/);
  assert.match(line, /on current rosters, rest of season \(5 games left\)/);
  assert.match(simScopeLine(forecast({ weeks_remaining: 1 })), /\(1 game left\)/);
  assert.match(simScopeLine(forecast(), 'full'), /offseason/);
});

test('swing factors: labels, impact and the empty-state intro', () => {
  assert.equal(simFactorKindLabel('game'), 'Key game');
  assert.equal(simFactorKindLabel('waiver'), 'Waiver wire');
  assert.equal(simFactorKindLabel('trade'), 'Trade');
  const game = { kind: 'game' as const, title: 't', detail: 'd', playoff_delta: 0.35, title_delta: 0.05, small: false };
  assert.equal(simFactorImpact(game), '+35 pts playoff odds, +5 pts title odds');
  assert.equal(simFactorImpact({ ...game, title_delta: 0 }), '+35 pts playoff odds');
  assert.equal(simFactorImpact({ ...game, playoff_delta: null, title_delta: null, small: true }), 'Small effect');
  assert.match(simFactorsIntro([]), /Nothing stands out/);
  assert.match(simFactorsIntro([game]), /move your odds most/);
});

test('a lookup failure is retryable copy and a real no-match asks the player to pick', () => {
  assert.equal(simReasonMessage('team_lookup_failed'), 'We could not reach Sleeper to find your team. Try again.');
  assert.equal(simReasonNeedsTeamPick('team_not_found'), true);
  assert.equal(simReasonNeedsTeamPick('team_lookup_failed'), false);
  assert.equal(simReasonNeedsTeamPick(''), false);
});

test('the Play Fantasy Sim promo is only for honest not-yet states, never failures', () => {
  for (const reason of ['team_not_found', 'team_lookup_failed', 'league_unavailable', 'players_unavailable', 'surprise']) {
    assert.equal(simReasonIsProblem(reason), true, reason);
  }
  for (const reason of ['season_complete', 'odds_unavailable', '', undefined]) {
    assert.equal(simReasonIsProblem(reason), false, String(reason));
  }
});

test('the picked team is stored per league', () => {
  assert.equal(simTeamChoiceKey('123'), 'sim:team:123');
  assert.notEqual(simTeamChoiceKey('123'), simTeamChoiceKey('124'));
});
