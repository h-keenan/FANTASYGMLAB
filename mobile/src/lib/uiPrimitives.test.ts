import assert from 'node:assert/strict';
import test from 'node:test';

import { continueInStats, leagueNewsRow, leagueRowSub, leagueStatusLabel, leagueStatusTone, LEAGUE_ROW_COPY } from './leagueRowView.ts';
import { joinSubParts, normalizeTagTone, PRIMITIVE_TEST_IDS, segmentedPill, sentenceCase } from './uiPrimitives.ts';

test('normalizeTagTone never returns a red tone', () => {
  for (const tone of ['danger', 'negative', 'risk', 'error', 'critical', 'red', 'DANGER']) assert.equal(normalizeTagTone(tone), 'caution');
  assert.equal(normalizeTagTone('positive'), 'positive');
  assert.equal(normalizeTagTone('accent'), 'accent');
  assert.equal(normalizeTagTone('whatever'), 'neutral');
  assert.equal(normalizeTagTone(undefined), 'neutral');
});

test('sentenceCase converts all-caps labels and leaves badges and mixed case alone', () => {
  assert.equal(sentenceCase('TOP ADD'), 'Top add');
  assert.equal(sentenceCase('OPEN WAIVERS'), 'Open waivers');
  assert.equal(sentenceCase('WR'), 'WR');
  assert.equal(sentenceCase('A. Receiver'), 'A. Receiver');
  assert.equal(sentenceCase(null), '');
});

test('joinSubParts uses a middle dot and skips empty parts', () => {
  assert.equal(joinSubParts(['WR', '', null, 'TM', ' best add ']), 'WR · TM · best add');
});

test('segmentedPill geometry', () => {
  assert.deepEqual(segmentedPill(2, 1), { widthPct: 50, offsetPct: 50 });
  assert.equal(segmentedPill(4, 9).offsetPct, 75);
  assert.deepEqual(segmentedPill(0, -1), { widthPct: 100, offsetPct: 0 });
});

test('test ids are the shared set', () => {
  assert.equal(PRIMITIVE_TEST_IDS.photoRow, 'photo-row');
  assert.equal(PRIMITIVE_TEST_IDS.heroCard, 'hero-card');
});

test('continueInStats only shows facts that exist', () => {
  assert.deepEqual(continueInStats({ record: '4-2', rank: '3rd of 12', teamCount: 12 }), [
    { key: 'record', value: '4-2', label: 'Record' },
    { key: 'rank', value: '3rd', label: 'of 12 teams' },
  ]);
  assert.deepEqual(continueInStats({ record: '', rank: '' }), []);
  assert.deepEqual(continueInStats({ record: '0-0', newsCount: 2, injuryCount: 1 }).map((s) => s.key), ['record', 'news']);
});

test('league row copy is sentence case with no em-dash', () => {
  for (const text of Object.values(LEAGUE_ROW_COPY)) {
    assert.ok(!text.includes('—'));
    assert.notEqual(text, text.toUpperCase());
  }
  assert.equal(leagueRowSub(['Your team', '2-4', '', '9th of 12']), 'Your team · 2-4 · 9th of 12');
  assert.equal(leagueStatusTone('Playoff spot in reach'), 'positive');
  assert.equal(leagueStatusTone(null), 'neutral');
  assert.equal(leagueStatusTone('Outside playoff line'), 'neutral');
});

test('leagueStatusLabel shortens the status to a one-line pill label', () => {
  assert.equal(leagueStatusLabel('Playoff seed #3'), 'Playoffs');
  assert.equal(leagueStatusLabel('On the bubble'), 'Bubble');
  assert.equal(leagueStatusLabel('Outside playoff line'), 'Out');
  assert.equal(leagueStatusLabel('Eliminated'), 'Eliminated');
  assert.equal(leagueStatusLabel(null), '');
});

test('leagueNewsRow counts news and injuries and flags an injury', () => {
  assert.deepEqual(leagueNewsRow({ newsCount: 2, injuryCount: 1 }), { title: 'News', subtitle: '2 news items, 1 injured player', value: '3', hasInjury: true });
  assert.equal(leagueNewsRow({ newsCount: 1 }).subtitle, '1 news item, 0 injured players');
  assert.equal(leagueNewsRow({}).hasInjury, false);
});
