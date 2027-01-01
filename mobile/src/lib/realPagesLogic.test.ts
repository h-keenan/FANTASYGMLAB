import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { REAL_ANSWERS } from './realServerAnswers.ts';
import { realHeroTiles, realSeasonNote, simSidePoints } from './simReal.ts';
import { simTeamRecordLine } from './simLeagueRosters.ts';

type RosterTeam = Parameters<typeof simTeamRecordLine>[0];

const MODEL_KEYS = new Set(['projection', 'next_projection', 'ros_mean', 'floor', 'ceiling', 'adp', 'grade', 'grade_letter', 'win_prob', 'projected_total', 'odds', 'power_rank', 'proj', 'expected_wins', 'over_proj', 'projected']);

function walk(node: unknown, visit: (key: string, value: unknown) => void): void {
  if (Array.isArray(node)) node.forEach((x) => walk(x, visit));
  else if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      visit(k, v);
      walk(v, visit);
    }
  }
}

describe('what a real league answers, as the app reads it', () => {
  const moments = Object.keys(REAL_ANSWERS);
  it('has every moment the page tests use', () => {
    assert.deepEqual(moments.sort(), ['before', 'ended', 'lobby', 'mid', 'settled']);
  });
  for (const moment of Object.keys(REAL_ANSWERS)) {
    it(`carries no number of the simulated model in the ${moment} answers`, () => {
      walk(REAL_ANSWERS[moment], (k, v) => {
        if (MODEL_KEYS.has(k)) assert.ok(v === null || v === undefined || typeof v === 'boolean', `${moment}: ${k} = ${JSON.stringify(v)}`);
      });
    });
    it(`carries no text a screen would show as a hole in the ${moment} answers`, () => {
      walk(REAL_ANSWERS[moment], (k, v) => {
        if (typeof v === 'string') assert.doesNotMatch(v, /undefined|NaN|\[object|\bnull\b/, `${moment}: ${k} = ${v}`);
      });
    });
    it(`names no outside provider or photo in the ${moment} answers`, () => {
      const text = JSON.stringify(REAL_ANSWERS[moment]);
      assert.doesNotMatch(text, /sleeper|espn|sleepercdn|espncdn/i);
      walk(REAL_ANSWERS[moment], (k, v) => {
        if (k === 'headshot_id') assert.equal(v, null);
      });
    });
  }
});

describe('real league wording helpers', () => {
  const team = (over: Partial<RosterTeam>) => ({ record: { wins: 0, losses: 0, ties: 0, rank: 1, pf: 0 }, power_rank: null, ...over }) as unknown as RosterTeam;
  it('draws no power part when there is no power rank', () => {
    assert.equal(simTeamRecordLine(team({})), '0-0');
    assert.equal(simTeamRecordLine(team({ record: { wins: 2, losses: 1, ties: 0, rank: 3, pf: 269.4 } as never })), '2-1 · #3 · 269.4 PF');
    assert.doesNotMatch(simTeamRecordLine(team({ record: null as never })), /null|NaN|undefined/);
  });
  it('shows power only when the game has one', () => {
    assert.equal(simTeamRecordLine(team({ power_rank: 4 })), '0-0 · Power #4');
  });
  it('shows a side point total only once the game is final', () => {
    assert.equal(simSidePoints({ points: 12.34 }), '12.3');
    assert.equal(simSidePoints({ points: null }), 'Not yet');
    assert.equal(simSidePoints(undefined), 'Not yet');
  });
  it('has two hero tiles with no percentile and no projection', () => {
    const tiles = realHeroTiles({ locked: false, bye: false, kickoff_at: '2027-09-12T17:00:00Z', season_points: 0, games: 0 });
    assert.equal(tiles.length, 2);
    for (const t of tiles) {
      assert.equal(t.percentile, null);
      assert.doesNotMatch(`${t.label} ${t.value} ${t.note}`, /proj|NaN|undefined|null/i);
    }
    assert.equal(realHeroTiles({ bye: true }).at(0)?.value, 'Bye');
    assert.equal(realHeroTiles({ nfl_status: 'Out' }).at(0)?.value, 'Out');
  });
  it('words the season note without a forecast', () => {
    assert.equal(realSeasonNote(14), "Your real league's season: 14 weeks plus playoffs, scored from nflverse stats.");
  });
});
