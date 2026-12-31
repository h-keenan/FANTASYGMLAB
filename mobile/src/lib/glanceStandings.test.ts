import assert from 'node:assert/strict';
import { test } from 'node:test';

import { standingsFromGlance } from './glanceStandings.ts';
import { buildSwitcher, EMPTY_SWITCHER_SOURCES } from './placeSwitcher.ts';

const league = (id: string, record: object | null) => ({ league_id: id, league_name: id, team_name: 't', record, waiver: null, trade: null, news: { news_count: 0, injury_count: 0 }, need: null });
const rec = { wins: 7, losses: 3, ties: 0, record_label: '7-3', standing_rank: 2, team_count: 12, playoff_status: '', standings_available: true };

test('a league with a record reads as "7-3, 2nd of 12"; one without keeps no entry', () => {
  const s = standingsFromGlance({ ok: true, is_premium: true, lens: 'Dynasty', leagues: [league('L1', rec), league('L2', null), league('L3', { ...rec, standing_rank: null, standings_available: false })], failed_leagues: [] } as never);
  assert.deepEqual(s.L1, { record: '7-3', place: '2nd of 12' });
  assert.equal(s.L2, undefined);
  assert.deepEqual(s.L3, { record: '7-3', place: null });
  assert.deepEqual(standingsFromGlance(null), {});
});

test('the switcher rows show record and place, and keep "12 teams" where nothing is cached', () => {
  const place = { kind: 'all' } as const;
  const model = buildSwitcher({
    place,
    leagues: [{ league_id: 'L1', league_name: 'One', teams: 12 }, { league_id: 'L2', league_name: 'Two', teams: 10 }],
    sources: EMPTY_SWITCHER_SOURCES,
    query: '',
    sport: null,
    standings: { L1: { record: '7-3', place: '2nd of 12' } },
  });
  const lines = Object.fromEntries(model.real.map((r) => [r.title, r.line]));
  assert.equal(lines.One, '7-3, 2nd of 12');
  assert.equal(lines.Two, '10 teams');
});
