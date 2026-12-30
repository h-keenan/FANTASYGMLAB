import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { rankingsReasonMessage } from './notReadyPages.ts';
import { rankingsRowSignals } from './rankingsRowSignals.ts';

test('a team shows its archetype, trade history and every signal', () => {
  assert.deepEqual(rankingsRowSignals({ archetype_label: 'Contender', trade_tendency: 'Seller', team_badges: ['Hot Streak', 'Pick Hoarder'] }), [
    'Contender',
    'Real history of selling',
    'Hot Streak',
    'Pick Hoarder',
  ]);
  assert.deepEqual(rankingsRowSignals({ archetype_label: null, trade_tendency: 'Neutral', team_badges: [] }), []);
  assert.deepEqual(rankingsRowSignals({ archetype_label: null, trade_tendency: 'Buyer', team_badges: [] }), ['Real history of buying']);
});

test('the not-ready sentences match the website', () => {
  assert.match(rankingsReasonMessage('no_player_data'), /Player data isn't available/);
  assert.match(rankingsReasonMessage('no_rankings_data'), /enough roster data/);
  assert.match(rankingsReasonMessage('anything'), /aren't available for this league right now/);
});

test('League Rankings is one list: the Teams screen has no second per-team list under the switch', () => {
  const source = readFileSync(join(import.meta.dirname, '../screens/TeamsScreen.tsx'), 'utf8');
  assert.doesNotMatch(source, /FlatList/);
  assert.doesNotMatch(source, /TeamRowCard/);
  assert.match(source, /<TopAndYouList/);
  assert.match(source, /rankingsReasonMessage/);
});
