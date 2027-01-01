import { expect, it } from 'vitest';

import { biggestNeedView, isOffseasonNeed, myTeamHeroView, playersCountLabel, rosterAverageAge, rosterRowView, findHelpLabel, seeAllLabel, strengthChips, tradeIdeasLabel, topCountLabel } from './myTeamView';

const ranking = { team_name: 'Dynasty Overlords', wins: 4, losses: 2, ties: 0, power_rank: 3, power_rank_tied: false, average_age: 26.4, archetype_label: 'Win-Now Contender', strategy_label: 'Contender' };

it('hero shows record, rank of N teams and average age from the ranking', () => {
  const hero = myTeamHeroView({ ranking, leagueSize: 12, roster: [] });
  expect(hero.kicker).toBe('Your team');
  expect(hero.title).toBe('Dynasty Overlords');
  expect(hero.tag).toEqual({ label: 'Win-Now Contender', tone: 'accent' });
  expect(hero.tiles.map((t) => [t.value, t.label])).toEqual([['4-2', 'Record'], ['3rd', 'of 12 teams'], ['26.4', 'Avg age']]);
});

it('hero derives age from the roster and leaves out tiles it has no data for', () => {
  expect(rosterAverageAge([{ age: 24 }, { age: 26 }, { age: null }])).toBe(25);
  expect(rosterAverageAge([{ age: null }])).toBe(null);
  const hero = myTeamHeroView({ ranking: null, leagueSize: 0, roster: [{ age: null }] });
  expect(hero.title).toBe('Your team');
  expect(hero.kicker).toBe(null);
  expect(hero.tag).toBe(null);
  expect(hero.tiles).toEqual([]);
});

it('a tied rank says so and a missing league size falls back to Rank', () => {
  const hero = myTeamHeroView({ ranking: { ...ranking, power_rank_tied: true }, leagueSize: 0, roster: [] });
  expect(hero.tiles.find((t) => t.key === 'rank')).toEqual({ key: 'rank', value: 'T-3rd', label: 'Rank' });
});

it('strength chips are green when strong, amber when thin, neutral otherwise, never red', () => {
  const chips = strengthChips([
    { position: 'QB', status: 'Strength', tone: 'success' },
    { position: 'WR', status: 'Covered', tone: 'information' },
    { position: 'RB', status: 'Thin', tone: 'warning' },
  ]);
  expect(chips.map((c) => [c.label, c.tone])).toEqual([['QB strength', 'positive'], ['WR covered', 'neutral'], ['RB thin', 'caution']]);
});

it('biggest need and trade label use the position when there is one', () => {
  expect(biggestNeedView({ value: 'Running Back', note: 'Two RBs carry the room.' }, 'RB')).toEqual({ title: 'Biggest need: RB', note: 'Two RBs carry the room.' });
  expect(biggestNeedView(null, null)).toBe(null);
  expect(tradeIdeasLabel('RB')).toBe('See trade ideas for RB');
  expect(tradeIdeasLabel(null)).toBe('See trade ideas');
});

it('roster rows use J. Surname, a middle-dot subline, and a plain overall number', () => {
  const row = rosterRowView({ player_id: '1', name: 'Jalen Hurts', position: 'QB', team: 'PHI', overall_rating: 94.2, opportunity_label: 'Role rising' });
  expect(row.title).toBe('J. Hurts');
  expect(row.sub).toBe('QB · PHI · Role rising');
  expect(row.trailingValue).toBe('94');
  expect(row.trailingLabel).toBe('Overall'); // module 3: row labels are sentence case
  expect(row.trailingTag).toBe(null);
});

it('an injury replaces the overall number with its real status chip', () => {
  const row = rosterRowView({ player_id: '2', name: 'Test Runner', position: 'RB', team: 'SF', injury_label: 'Q', overall_rating: 80 });
  expect(row.sub).toBe('RB · SF · Questionable');
  expect(row.trailingValue).toBe(null);
  expect(row.trailingTag).toBe(null);
  expect(row.trailingInjury).toMatchObject({ text: 'Questionable', tone: 'warning' });
});

it('final statuses show their real name in red, never Check status', () => {
  const chip = (injury_label?: string, ruled_out?: boolean) => rosterRowView({ player_id: '3', name: 'Jalen Hurts', position: 'QB', team: 'PHI', injury_label, ruled_out, overall_rating: 90 });
  for (const [label, text] of [['IR', 'IR'], ['Injured reserve', 'IR'], ['Out', 'Out'], ['PUP', 'PUP'], ['SUS', 'Suspended'], ['D', 'Doubtful']] as const) {
    const row = chip(label);
    expect(row.trailingInjury).toMatchObject({ text, tone: 'danger' });
    expect(row.trailingTag).toBe(null);
  }
  expect(chip(undefined, true).trailingInjury).toMatchObject({ text: 'Out', tone: 'danger' });
  expect(chip('IR').sub).toBe('QB · PHI · Injured reserve');
});

it('Check status stays only for a label we cannot read', () => {
  const row = rosterRowView({ player_id: '4', name: 'Test Runner', position: 'RB', team: 'SF', injury_label: 'Illness?', overall_rating: 80 });
  expect(row.trailingInjury).toBe(null);
  expect(row.trailingTag).toEqual({ label: 'Check status', tone: 'caution' });
});

it('no overall rating means no number; IDP may fall back to the model value', () => {
  const p = { player_id: '3', name: 'Test Edge', position: 'DL', team: 'DAL', overall_rating: null, score: 1234 };
  expect(rosterRowView(p).trailingValue).toBe(null);
  const idp = rosterRowView(p, { valueFallback: true });
  expect(idp.trailingValue).toBe('1,234');
  expect(idp.trailingLabel).toBe('value');
});

it('count labels', () => {
  expect(topCountLabel(10, 3)).toBe('top 3 of 10');
  expect(topCountLabel(3, 3)).toBe(null);
  expect(seeAllLabel('starters', 10, 3, false)).toBe('See all 10 starters');
  expect(seeAllLabel('bench players', 18, 3, false)).toBe('See all 18 bench players');
  expect(seeAllLabel('starters', 10, 3, true)).toBe('Show fewer');
  expect(seeAllLabel('starters', 3, 3, false)).toBe(null);
  expect(findHelpLabel('RB')).toBe('Find RB help');
  expect(playersCountLabel(1)).toBe('1 player');
  expect(playersCountLabel(2)).toBe('2 players');
});

it('an offseason-framed need leads with "Offseason target" and the server reason, and flags the look-ahead', () => {
  const need = { value: 'TE', note: '3 weeks left while rebuilding: aging starter Travis Kelce with no young cover.', framing: 'offseason' as const };
  expect(biggestNeedView(need, 'TE')).toEqual({ title: 'Offseason target: TE', note: need.note });
  expect(isOffseasonNeed(need)).toBe(true);
  expect(isOffseasonNeed({ framing: 'current' })).toBe(false);
  expect(isOffseasonNeed(null)).toBe(false);
});

it('roster rows carry a quiet "last wk" note only when last week points are real', () => {
  const base = { player_id: '1', name: 'Jalen Hurts', position: 'QB', team: 'PHI', overall_rating: 94.2 };
  expect(rosterRowView({ ...base, last_week_points: 21.44 }).trailingNote).toBe('21.4 last wk');
  expect(rosterRowView({ ...base, last_week_points: 0 }).trailingNote).toBe('0.0 last wk');
  expect(rosterRowView({ ...base, last_week_points: null }).trailingNote).toBe(null);
  expect(rosterRowView(base).trailingNote).toBe(null);
});
