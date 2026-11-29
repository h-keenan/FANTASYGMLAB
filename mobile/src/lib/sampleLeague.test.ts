import assert from 'node:assert/strict';
import test from 'node:test';

import { SAMPLE_ROSTER, SAMPLE_TRADE, sampleTradeVerdict } from './sampleLeague.ts';

test('sample trade verdict is deterministic', () => {
  const v = sampleTradeVerdict(SAMPLE_TRADE);
  assert.equal(v.giveTotal, 92);
  assert.equal(v.getTotal, 90);
  assert.equal(v.label, 'Fair');
});

test('sample dashboard maps to real Dashboard shapes with no player ids', async () => {
  const { sampleDashboardItems, sampleThisWeek, sampleTeamSnapshot, samplePulseTeams } = await import('./sampleDashboard.ts');
  const items = sampleDashboardItems();
  assert.equal(items.filter((i) => i.category === 'top_priority').length, 1);
  assert.ok(items.every((i) => i.route_player_id === '' && i.mentioned_players?.length === 0));
  assert.equal(sampleThisWeek().week, 6);
  assert.equal(sampleTeamSnapshot().power_rank, 3);
  assert.ok(samplePulseTeams().length > 2);
});

test('sample roster ids are unique', () => {
  const ids = SAMPLE_ROSTER.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('sample Today model is fully populated: no unavailable tile, a matchup line, faces, a drop pair and trade face stacks', async () => {
  const { sampleTodayModel } = await import('./sampleDashboard.ts');
  const { line, overview, move } = sampleTodayModel(1_800_000_000_000);
  assert.equal(line.opponentName, 'Example Eagles');
  assert.equal(line.winPercent, 62);
  assert.match(move.text, /^Start .* over /);
  const by = Object.fromEntries(overview.rows.map((r) => [r.key, r]));
  assert.ok(by.lineup.faces.length > 1);
  assert.ok(by.playoffs.ring != null);
  assert.ok(by.waivers.players.length === 1 && by.waivers.drop);
  assert.ok(by.trades.give.length > 0 && by.trades.get.length > 0);
  assert.ok(by.news.players.length === 1);
  assert.ok(by.nextWeek.big);
  for (const r of overview.rows) assert.ok(!/unavailable|is off/i.test(r.status), r.status);
});
