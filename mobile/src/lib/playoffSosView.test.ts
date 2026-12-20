import test from 'node:test';
import assert from 'node:assert/strict';
import { hasUsableSos, parsePlayoffSos, rankedAt, scheduleLine, sosSummaryTexts, sosTopRows, sosWeeksLabel, vsAvgLine } from './playoffSosView.ts';

function team(name: string, qbRank: number | null, pct = 5) {
  return {
    team: name,
    confidence: null,
    opponents: [
      { week: 15, opponent: 'DEN', is_home: true },
      { week: 16, opponent: 'LV', is_home: false },
      { week: 17, opponent: null, is_home: null },
    ],
    by_position: qbRank === null ? {} : { QB: { avg_points_allowed: 18, vs_league_avg_pct: pct, rank_easiest: qbRank, of: 32 } },
  };
}
const body = (teams: unknown[]) => ({ status: 'ok', generated_at: '2026-12-01T00:00:00Z', season: 2026, weeks: [15, 16, 17], methodology: 'm', teams });

test('parse keeps good teams, marks empty as unavailable, rejects junk', () => {
  assert.equal(parsePlayoffSos(null), null);
  assert.equal(parsePlayoffSos({ season: 2026 }), null);
  assert.equal(parsePlayoffSos(body([]))?.status, 'unavailable');
  assert.equal(parsePlayoffSos(body([team('KC', 1), { team: 5 }]))?.teams.length, 1);
});

test('usable needs sixteen rated teams', () => {
  assert.equal(hasUsableSos(parsePlayoffSos(body([team('KC', 1)]))), false);
  const many = Array.from({ length: 16 }, (_, i) => team(`T${i}`, i + 1));
  assert.equal(hasUsableSos(parsePlayoffSos(body(many))), true);
});

test('ranking is easiest first and skips unrated teams', () => {
  const sos = parsePlayoffSos(body([team('B', 2), team('A', 1), team('C', null)]))!;
  assert.deepEqual(rankedAt(sos, 'QB').map((r) => r.team.team), ['A', 'B']);
});

test('wording: schedule line, weeks, percent, summary and top rows', () => {
  const sos = parsePlayoffSos(body([team('B', 2, -4), team('A', 1, 12.34)]))!;
  assert.equal(scheduleLine(sos.teams[0]), 'W15 vs DEN, W16 @ LV, W17 BYE');
  assert.equal(sosWeeksLabel(sos), 'Weeks 15 to 17');
  assert.equal(sosWeeksLabel(null), 'Weeks 15 to 17');
  assert.equal(vsAvgLine(12.34), '+12.3% vs avg');
  assert.equal(vsAvgLine(-4), '-4.0% vs avg');
  assert.deepEqual(sosSummaryTexts(sos), ['Weeks 15 to 17', 'QB A']);
  const groups = sosTopRows(sos, 1);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].rows.map((r) => [r.team, r.favorable]), [['A', true]]);
  assert.equal(sosTopRows(sos, 3)[0].rows[1].favorable, false);
});
