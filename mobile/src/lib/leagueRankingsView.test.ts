import assert from 'node:assert/strict';
import test from 'node:test';

import { hasGap, moreTeamsLabel, orderTeams, rankFraction, rankText, rankTone, rankingsHeroView, rankingsRowView, seatChips, seeAllTeamsLabel, topAndYou, type RankingsTeamLike } from './leagueRankingsView.ts';

function team(i: number, over: Partial<RankingsTeamLike> = {}): RankingsTeamLike {
  return {
    roster_id: String(i), team_name: `Team ${i}`, owner_name: `owner${i}`, record_label: `${12 - i}-${i}`, points_for_label: '1,000.0',
    standing_rank: i, power_rank: 13 - i, power_rank_tied: false, power_score: 5000 + i,
    franchise_rank: 3, franchise_rank_tied: false, draft_capital_rank: 1, draft_capital_rank_tied: false,
    starter_rank: 11, starter_rank_tied: false, bench_rank: 4, bench_rank_tied: false, ...over,
  };
}
const teams = Array.from({ length: 12 }, (_, i) => team(i + 1));

test('ranks are worded and toned green only in the top third, never red', () => {
  assert.equal(rankText(4), '#4');
  assert.equal(rankText(4, true), 'T4');
  assert.equal(rankText(null), 'N/A');
  assert.equal(rankFraction(1, 12), 1);
  assert.equal(rankTone(3, 12), 'positive');
  assert.equal(rankTone(11, 12), 'neutral');
});

test('seat chips light the playoff seats and the viewer seat', () => {
  const chips = seatChips(12, 9, 6);
  assert.deepEqual(chips.filter((c) => c.state === 'playoff').map((c) => c.n), [1, 2, 3, 4, 5, 6]);
  assert.equal(chips.find((c) => c.state === 'you')?.n, 9);
});

test('each rank is one line with a bar position that holds for 8 to 32 teams and ties', () => {
  for (const total of [8, 12, 32]) {
    const first = rankingsHeroView(team(1, { power_rank: 1 }), total, { standingsAvailable: true });
    assert.equal(first.powerSeat.rankText, `#1 of ${total}`);
    assert.equal(first.powerSeat.fill, 1);
    assert.equal(first.powerSeat.tone, 'positive');
    const last = rankingsHeroView(team(total, { power_rank: total }), total, { standingsAvailable: true });
    assert.ok(last.powerSeat.fill > 0 && last.powerSeat.fill <= 0.125);
    assert.equal(last.powerSeat.tone, 'neutral');
  }
  assert.equal(rankingsHeroView(team(3, { power_rank: 3, power_rank_tied: true }), 8, { standingsAvailable: true }).powerSeat.rankText, 'T3 of 8');
  const unranked = rankingsHeroView(team(3, { power_rank: null }), 8, { standingsAvailable: true });
  assert.equal(unranked.powerSeat.rankText, 'N/A');
  assert.equal(unranked.powerSeat.fill, 0);
});

test('the hero reads the viewer ranks', () => {
  const hero = rankingsHeroView(team(9, { power_rank: 11, record_label: '6-8' }), 12, { playoffTeams: 6, weekLabel: 'Through week 14' });
  assert.equal(hero.title, 'Roster Power #11 of 12');
  assert.equal(hero.subtitle, 'Record 6-8 · Standings #9');
  assert.equal(hero.playoffLine, 'Playoff line after #6');
  assert.deepEqual(hero.bars.map((b) => b.tone), ['positive', 'positive', 'neutral', 'positive']);
  assert.equal(rankingsHeroView(team(9), 12, { standingsAvailable: false }).standingsSeat, null);
});

test('top three and you, with a gap and an in-place expand', () => {
  const ordered = orderTeams(teams, 'standings');
  const { head, pinned, rest } = topAndYou(ordered, '9');
  assert.deepEqual(head.map((t) => t.roster_id), ['1', '2', '3']);
  assert.equal(pinned?.roster_id, '9');
  assert.equal(rest.length, 9);
  assert.equal(hasGap(ordered, pinned), true);
  assert.equal(hasGap(ordered, topAndYou(ordered, '4').pinned), false);
  assert.equal(seeAllTeamsLabel(12, false), 'See all 12 teams');
  assert.equal(moreTeamsLabel(12), '9 more');
});

test('rows are worded per view with no em-dash', () => {
  const row = rankingsRowView(teams[0], 'standings', 12, '1');
  assert.equal(row.metric, '11-1');
  assert.equal(row.sub, 'owner1 · PF 1,000.0');
  assert.equal(row.mine, true);
  assert.equal(rankingsRowView(teams[0], 'power', 12, '').metric, '5,001');
  assert.ok(!/—/.test(JSON.stringify(rankingsHeroView(teams[0], 12, { playoffTeams: 6 }))));
});
