// Run with: node --experimental-strip-types --test src/lib/prospectProfile.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PROSPECT_SORT_OPTIONS,
  lastSeasonHeroTile,
  nextPickOf,
  pickChipLabel,
  prospectListDetail,
  prospectShowingLine,
  prospectStatColumns,
  prospectStatSummary,
  seasonTables,
  topProspectsAtPick,
  whyScoreRows,
  adpHeroTile,
  advancedTiles,
  gameStatLine,
  handOffPlayerId,
  heightLabel,
  lineTiles,
  normalizeProspectProfile,
  prospectMetaLine,
  prospectWeeklySeries,
  recruitingTiles,
  roundHeroTile,
} from './prospectProfile.ts';

test('size and header line come from what is on file only', () => {
  assert.equal(heightLabel(76), `6'4"`);
  assert.equal(heightLabel(null), null);
  assert.equal(prospectMetaLine(2027, { class_year: 3, height_in: 76, weight_lb: 220, hometown: null, school_logo_url: null }), `Class of 2027 · 6'4" · 220 lb`);
  assert.equal(prospectMetaLine(2027, null), 'Class of 2027');
});

test('stat tiles lead with the position main line', () => {
  const line = { passing: { yds: 3000, td: 25, int: 5, cmp: 200, att: 300 }, rushing: { yds: 200, td: 3, car: 50 } };
  assert.deepEqual(lineTiles(line, 'QB').slice(0, 3).map((t) => t.label), ['Pass yds', 'Pass TD', 'INT']);
  assert.equal(lineTiles(line, 'QB').find((t) => t.label === 'Comp %')?.value, '66.7%');
  assert.deepEqual(lineTiles({}, 'QB'), []);
});

test('weekly series skips games with no scoring and game lines read well', () => {
  assert.equal(gameStatLine({ passing: { yds: 312, td: 3 } }, 'QB'), '312 pass yds · 3 pass TD');
  const s = prospectWeeklySeries({ season: 2026, games: [{ week: 1, opponent: 'A', fantasy_points: 18 }, { week: 2, opponent: 'B', fantasy_points: null }] });
  assert.deepEqual(s?.weeks.map((w) => w.week), [1]);
  assert.equal(prospectWeeklySeries(null), null);
});

test('advanced, recruiting, ADP and round tiles never fill in what is missing', () => {
  const adv = advancedTiles({ season: 2026, ppa: { avg: { all: 0.42 } }, usage: { overall: 0.31 } }, 'QB');
  assert.deepEqual(adv.map((t) => `${t.label}=${t.value}`), ['PPA / play=+0.42', 'Usage=31%']);
  assert.deepEqual(advancedTiles(null, 'QB'), []);
  assert.deepEqual(recruitingTiles({ year: 2023, stars: 5, rating: 0.9998, national_rank: 1, high_school: null, city: null, state: null }).map((t) => t.value), ['5-star', '#1', '0.9998', '2023']);
  assert.equal(adpHeroTile(null).note, 'No ADP yet');
  assert.equal(roundHeroTile(1.6, 5).value, '2');
  assert.equal(roundHeroTile(null, 0).value, '—');
});

test('hand-off needs a Sleeper id; payload lists default', () => {
  assert.equal(handOffPlayerId({ sleeper_player_id: '12345' }), '12345');
  assert.equal(handOffPlayerId({ sleeper_player_id: null }), null);
  const body = normalizeProspectProfile({ ok: true });
  assert.deepEqual(body.seasons, []);
  assert.equal(body.weekly, null);
});

// --- Prospects redesign (2026-12-22) ---
const DRAFT_ROWS = [
  { position: 'RB', draft_year: 2027, projected_rating: { value: 61 } },
  { position: 'QB', draft_year: 2027, projected_rating: { value: 82 } },
  { position: 'WR', draft_year: 2027, projected_rating: { value: 74 } },
  { position: 'TE', draft_year: 2028, projected_rating: { value: 90 } },
  { position: 'WR', draft_year: 2027, projected_rating: null },
];

test('stat columns are position specific and never invent a zero', () => {
  assert.deepEqual(prospectStatColumns('QB', { season: 2026, passing: { yds: 3412, td: 28, pct: 67.1 } }), [{ label: 'Pass yds', value: '3,412' }, { label: 'TD', value: '28' }, { label: 'Comp %', value: '67.1' }]);
  assert.deepEqual(prospectStatColumns('RB', { season: 2026, rushing: { yds: 1284, td: 14, car: 210 } }).map((c) => c.value), ['1,284', '14', '6.1']);
  assert.deepEqual(prospectStatColumns('TE', { season: 2026, receiving: { rec: 52, yds: 688, td: 6 } }).map((c) => c.label), ['Rec', 'Rec yds', 'TD']);
  assert.deepEqual(prospectStatColumns('WR', null).map((c) => c.value), ['N/A', 'N/A', 'N/A']);
  assert.deepEqual(prospectStatColumns('QB', { season: 2026, passing: { yds: 100, td: 1, cmp: 30, att: 50 } })[2].value, '60.0');
});

test('list detail line and sort labels', () => {
  assert.deepEqual(prospectListDetail('State U', 3, 2027), 'State U · Jr, 2027');
  assert.deepEqual(prospectListDetail('State U', null, null), 'State U');
  assert.deepEqual(prospectShowingLine(5, 907, 'projected'), 'Showing 5 of 907 · sorted by Projected score');
  assert.deepEqual(PROSPECT_SORT_OPTIONS.map((o) => o.value), ['projected', 'class', 'yards', 'td', 'ppa', 'school']);
});

test('last-season hero tile leads with the key stat of his position', () => {
  assert.deepEqual(lastSeasonHeroTile('QB', { season: 2026, passing: { yds: 3412, td: 28, pct: 67.1 } }), { label: 'Pass yds, 2026', value: '3,412', note: '28 TD · 67.1%' });
  assert.deepEqual(lastSeasonHeroTile('WR', { season: 2026, receiving: { rec: 74, yds: 1106, td: 11 } }), { label: 'Rec yds, 2026', value: '1,106', note: '74 rec · 11 TD' });
  assert.deepEqual(lastSeasonHeroTile('WR', null), null);
});

test('why-this-score uses the real formula weights and leaves missing inputs null', () => {
  assert.deepEqual(whyScoreRows({ value: 70, projected: true, label: 'Projected', basis: 'college_production', confidence: 'medium', components: { production: 72, efficiency: 64, class_year: 80 }, weights: { production: 45, efficiency: 20, pedigree: 20, class_year: 15 }, formula_version: 1 }).map((r) => [r.key, r.weight, r.value]), [['production', 45, 72], ['efficiency', 20, 64], ['pedigree', 20, null], ['class_year', 15, 80]]);
  assert.deepEqual(whyScoreRows(null), []);
});

test('season tables put his own position first and skip groups he has no line in', () => {
  assert.deepEqual(seasonTables([{ season: 2025, team: 'X', fantasy_points: null, passing: { yds: 2790, td: 21, int: 7, pct: 64.8 } }, { season: 2026, team: 'X', fantasy_points: null, passing: { yds: 3412, td: 28, int: 8, pct: 67.1 }, rushing: { car: 74, yds: 311, td: 5 } }], 'QB').map((t) => [t.title, t.rows.map((r) => r.season)]), [['Passing', ['2026', '2025']], ['Rushing', ['2026']]]);
  assert.deepEqual(seasonTables([], 'WR'), []);
});

test('Draft module: best projected first, within the class of his next pick, with honest copy', () => {
  assert.deepEqual(nextPickOf([{ season: 2028, round: 1 }, { season: 2027, round: 2 }, { season: 2027, round: 1 }]), { season: 2027, round: 1 });
  assert.deepEqual(pickChipLabel({ season: 2027, round: 2 }), 'Your 2027 2nd');
  assert.deepEqual(pickChipLabel(null), null);
  assert.deepEqual(topProspectsAtPick(DRAFT_ROWS, { season: 2027, round: 1 }, new Set(['WR'])).rows.map((r) => r.position + r.projected_rating!.value), ['QB82', 'WR74', 'RB61']);
  assert.deepEqual(topProspectsAtPick(DRAFT_ROWS, { season: 2027, round: 1 }, new Set(['WR'])).copy, 'Best projected scores in the 2027 class. Tagged where a prospect fits a thin spot (WR).');
  assert.deepEqual(topProspectsAtPick(DRAFT_ROWS, { season: 2027, round: 1 }, null).copy.includes('no roster needs'), true);
  assert.deepEqual(topProspectsAtPick(DRAFT_ROWS, null, null).copy.startsWith('We could not find a pick'), true);
  assert.deepEqual(topProspectsAtPick(DRAFT_ROWS, null, null).rows.length, 4);
  assert.deepEqual(prospectStatSummary('WR', { season: 2026, receiving: { rec: 74, yds: 1106, td: 11 } }), '1,106 rec yds · 74 rec');
});
