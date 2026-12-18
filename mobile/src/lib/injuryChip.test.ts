import test from 'node:test';
import assert from 'node:assert/strict';
import { injuryChipKind, injuryChipView, injuryPanelView, weekRangesLabel } from './injuryChip.ts';
import type { InjuryRecordData } from './playerDepthInjury.ts';

const record: InjuryRecordData = {
  ok: true,
  current_season: 2026,
  current_season_tracked: true,
  current: { label: 'Injured Reserve', status: 'IR', severity: 'out', unavailable: true, body_part: 'Knee - ACL', practice: null, report: 'Surgery', line: 'Knee - ACL · IR' },
  current_season_snapshots: {
    missed_weeks: [10, 11, 12, 13, 14].map((week) => ({ week, status: 'IR', body_part: 'Knee - ACL' })),
    games_missed: 5,
    covered_weeks: [10, 11, 12, 13, 14],
    unknown_weeks: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    expected_return: null,
  },
  seasons: [{ season: 2026, games_missed: 5, stints: [] }, { season: 2025, games_missed: 2, stints: [] }],
  career_games_missed: 7,
  since_season: 2021,
  method: 'Method note.',
};

test('red for IR, PUP, Out and Doubtful and they pulse', () => {
  for (const status of ['IR', 'Injured Reserve', 'PUP', 'Out', 'Doubtful']) {
    const chip = injuryChipView({ status });
    assert.equal(chip?.tone, 'danger', status);
    assert.equal(chip?.pulse, true, status);
  }
});

test('yellow and still for Questionable', () => {
  const chip = injuryChipView({ status: 'Questionable' });
  assert.equal(chip?.tone, 'warning');
  assert.equal(chip?.pulse, false);
  assert.equal(chip?.text, 'Questionable');
});

test('unknown return reads ? wks for IR and is never invented', () => {
  assert.equal(injuryChipView({ status: 'IR' })?.text, 'IR | ? wks');
  assert.equal(injuryChipView({ status: 'Out' })?.text, 'Out');
  assert.equal(injuryChipView({ status: 'IR', expectedReturn: 'Wk 17' })?.text, 'IR | Wk 17');
});

test('accessible label carries status and body part', () => {
  assert.equal(injuryChipView({ status: 'IR', bodyPart: 'Knee - ACL' })?.ariaLabel, 'Injury: Injured reserve, Knee - ACL, return date unknown');
});

test('no chip for healthy, empty or non-injury statuses', () => {
  for (const status of [null, undefined, '', 'Active', 'Suspended', 'SUS']) assert.equal(injuryChipView({ status }), null);
  assert.equal(injuryChipKind('Healthy'), null);
});

test('weekRangesLabel compresses runs', () => {
  assert.equal(weekRangesLabel([10, 11, 12, 14]), 'Wk 10-12, 14');
  assert.equal(weekRangesLabel([]), '');
});

test('panel lists snapshot weeks and shows unknown weeks as unknown', () => {
  const chip = injuryChipView({ status: 'IR' })!;
  const view = injuryPanelView({ chip, record });
  assert.equal(view.expectedReturn, '?');
  assert.equal(view.currentSeasonLine, '5 games missed so far in 2026');
  assert.equal(view.unknownWeeksLine, 'Not tracked: Wk 1-9 (unknown, not healthy)');
  assert.equal(view.seasons[0].weeks, 'Wk 10-14');
  assert.equal(view.seasons[1].weeks, null);
  assert.equal(view.bodyPart, 'Knee - ACL');
});

test('panel never says zero for an untracked season without snapshots, and works before history loads', () => {
  const chip = injuryChipView({ status: 'IR' })!;
  const untracked: InjuryRecordData = { ...record, current_season_snapshots: undefined, current_season_tracked: false, seasons: [] };
  assert.equal(injuryPanelView({ chip, record: untracked }).currentSeasonLine, '2026 games not counted yet');
  const early = injuryPanelView({ chip, bodyPart: 'Knee', record: undefined });
  assert.equal(early.bodyPart, 'Knee');
  assert.equal(early.currentSeasonLine, null);
  assert.equal(early.news, null);
});

test('panel news only with a title; no em-dashes', () => {
  const chip = injuryChipView({ status: 'IR' })!;
  assert.deepEqual(injuryPanelView({ chip, record, news: { title: 'Achane out', link: 'https://x' } }).news, { title: 'Achane out', link: 'https://x' });
  assert.equal(injuryPanelView({ chip, record, news: { title: ' ' } }).news, null);
  assert.ok(!JSON.stringify(injuryPanelView({ chip, record })).includes('—'));
});
