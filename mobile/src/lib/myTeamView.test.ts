import assert from 'node:assert/strict';
import test from 'node:test';

import { biggestNeedView, isOffseasonNeed, myTeamHeroView, playersCountLabel, rosterAverageAge, rosterRowView, findHelpLabel, seeAllLabel, strengthChips, tradeIdeasLabel, topCountLabel } from './myTeamView.ts';

const ranking = { team_name: 'Dynasty Overlords', wins: 4, losses: 2, ties: 0, power_rank: 3, power_rank_tied: false, average_age: 26.4, archetype_label: 'Win-Now Contender', strategy_label: 'Contender' };

test('hero shows record, rank of N teams and average age from the ranking', () => {
  const hero = myTeamHeroView({ ranking, leagueSize: 12, roster: [] });
  assert.equal(hero.kicker, 'Your team');
  assert.equal(hero.title, 'Dynasty Overlords');
  assert.deepEqual(hero.tag, { label: 'Win-Now Contender', tone: 'accent' });
  assert.deepEqual(hero.tiles.map((t) => [t.value, t.label]), [['4-2', 'Record'], ['3rd', 'of 12 teams'], ['26.4', 'Avg age']]);
});

test('hero derives age from the roster and leaves out tiles it has no data for', () => {
  assert.equal(rosterAverageAge([{ age: 24 }, { age: 26 }, { age: null }]), 25);
  assert.equal(rosterAverageAge([{ age: null }]), null);
  const hero = myTeamHeroView({ ranking: null, leagueSize: 0, roster: [{ age: null }] });
  assert.equal(hero.title, 'Your team');
  assert.equal(hero.kicker, null);
  assert.equal(hero.tag, null);
  assert.deepEqual(hero.tiles, []);
});

test('a tied rank says so and a missing league size falls back to Rank', () => {
  const hero = myTeamHeroView({ ranking: { ...ranking, power_rank_tied: true }, leagueSize: 0, roster: [] });
  assert.deepEqual(hero.tiles.find((t) => t.key === 'rank'), { key: 'rank', value: 'T-3rd', label: 'Rank' });
});

test('strength chips are green when strong, amber when thin, neutral otherwise, never red', () => {
  const chips = strengthChips([
    { position: 'QB', status: 'Strength', tone: 'success' },
    { position: 'WR', status: 'Covered', tone: 'information' },
    { position: 'RB', status: 'Thin', tone: 'warning' },
  ]);
  assert.deepEqual(chips.map((c) => [c.label, c.tone]), [['QB strength', 'positive'], ['WR covered', 'neutral'], ['RB thin', 'caution']]);
});

test('biggest need and trade label use the position when there is one', () => {
  assert.deepEqual(biggestNeedView({ value: 'Running Back', note: 'Two RBs carry the room.' }, 'RB'), { title: 'Biggest need: RB', note: 'Two RBs carry the room.' });
  assert.equal(biggestNeedView(null, null), null);
  assert.equal(tradeIdeasLabel('RB'), 'See trade ideas for RB');
  assert.equal(tradeIdeasLabel(null), 'See trade ideas');
});

test('roster rows use J. Surname, a middle-dot subline, and a plain overall number', () => {
  const row = rosterRowView({ player_id: '1', name: 'Jalen Hurts', position: 'QB', team: 'PHI', overall_rating: 94.2, opportunity_label: 'Role rising' });
  assert.equal(row.title, 'J. Hurts');
  assert.equal(row.sub, 'QB · PHI · Role rising');
  assert.equal(row.trailingValue, '94');
  assert.equal(row.trailingLabel, 'Overall'); // module 3: row labels are sentence case (Value, Overall, Projected)
  assert.equal(row.trailingTag, null);
});

test('an injury replaces the overall number with its real status chip', () => {
  const row = rosterRowView({ player_id: '2', name: 'Test Runner', position: 'RB', team: 'SF', injury_label: 'Q', overall_rating: 80 });
  assert.equal(row.sub, 'RB · SF · Questionable');
  assert.equal(row.trailingValue, null);
  assert.equal(row.trailingTag, null);
  assert.equal(row.trailingInjury?.text, 'Questionable');
  assert.equal(row.trailingInjury?.tone, 'warning');
});

test('final statuses show their real name in red, never Check status', () => {
  const chip = (injury_label?: string, ruled_out?: boolean) => rosterRowView({ player_id: '3', name: 'Jalen Hurts', position: 'QB', team: 'PHI', injury_label, ruled_out, overall_rating: 90 });
  for (const [label, text] of [['IR', 'IR'], ['Injured reserve', 'IR'], ['Out', 'Out'], ['PUP', 'PUP'], ['SUS', 'Suspended'], ['D', 'Doubtful']] as const) {
    const row = chip(label);
    assert.equal(row.trailingInjury?.text, text);
    assert.equal(row.trailingInjury?.tone, 'danger');
    assert.equal(row.trailingTag, null);
  }
  assert.equal(chip(undefined, true).trailingInjury?.text, 'Out');
  assert.equal(chip('IR').sub, 'QB · PHI · Injured reserve');
});

test('Check status stays only for a label we cannot read', () => {
  const row = rosterRowView({ player_id: '4', name: 'Test Runner', position: 'RB', team: 'SF', injury_label: 'Illness?', overall_rating: 80 });
  assert.equal(row.trailingInjury, null);
  assert.deepEqual(row.trailingTag, { label: 'Check status', tone: 'caution' });
});

test('no overall rating means no number; IDP may fall back to the model value', () => {
  const p = { player_id: '3', name: 'Test Edge', position: 'DL', team: 'DAL', overall_rating: null, score: 1234 };
  assert.equal(rosterRowView(p).trailingValue, null);
  const idp = rosterRowView(p, { valueFallback: true });
  assert.equal(idp.trailingValue, '1,234');
  assert.equal(idp.trailingLabel, 'value');
});

test('count labels', () => {
  assert.equal(topCountLabel(10, 3), 'top 3 of 10');
  assert.equal(topCountLabel(3, 3), null);
  assert.equal(seeAllLabel('starters', 10, 3, false), 'See all 10 starters');
  assert.equal(seeAllLabel('bench players', 18, 3, false), 'See all 18 bench players');
  assert.equal(seeAllLabel('starters', 10, 3, true), 'Show fewer');
  assert.equal(seeAllLabel('starters', 3, 3, false), null);
  assert.equal(findHelpLabel('RB'), 'Find RB help');
  assert.equal(playersCountLabel(1), '1 player');
  assert.equal(playersCountLabel(2), '2 players');
});

test('an offseason-framed need leads with "Offseason target" and the server reason, and flags the look-ahead', () => {
  const need = { value: 'TE', note: '3 weeks left while rebuilding: aging starter Travis Kelce with no young cover.', framing: 'offseason' as const };
  assert.deepEqual(biggestNeedView(need, 'TE'), { title: 'Offseason target: TE', note: need.note });
  assert.equal(isOffseasonNeed(need), true);
  assert.equal(isOffseasonNeed({ framing: 'current' }), false);
  assert.equal(isOffseasonNeed(null), false);
});

test('roster rows carry a quiet "last wk" note only when last week points are real', () => {
  const base = { player_id: '1', name: 'Jalen Hurts', position: 'QB', team: 'PHI', overall_rating: 94.2 };
  assert.equal(rosterRowView({ ...base, last_week_points: 21.44 }).trailingNote, '21.4 last wk');
  assert.equal(rosterRowView({ ...base, last_week_points: 0 }).trailingNote, '0.0 last wk');
  assert.equal(rosterRowView({ ...base, last_week_points: null }).trailingNote, null);
  assert.equal(rosterRowView(base).trailingNote, null);
});
