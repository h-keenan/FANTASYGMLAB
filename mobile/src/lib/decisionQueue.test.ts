import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildDecisionQueue, clockFromHours, decisionScore, seeAllLabel, waiverCutFor, waiverLeadId, type DecisionInput, type DecisionItem } from './decisionQueue.ts';
import { buildTodayOverview } from './todayOverview.ts';

const mon = new Date(2026, 10, 9, 12);
const p = (id: string, name: string) => ({ player_id: id, name, position: 'RB', team: 'BUF', tier: 'starter', injury_label: '' });
const item = (over: Partial<DecisionItem> = {}): DecisionItem => ({
  category: 'top_priority', headline: 'Something', reason: 'Because', destination: 'gm_plan', route_player_id: '', route_player_name: '',
  route_player_position: '', route_player_team: '', route_player_tier: '', route_player_score: null, route_player_injury_status: '',
  mentioned_players: [], presentation: null, ...over,
});
const base = (over: Partial<DecisionInput> = {}): DecisionInput => ({ now: mon, moves: [], thisWeek: null, items: [], tradeWindow: null, ...over });

test('lineup holes are one decision with player rows and gain', () => {
  const q = buildDecisionQueue(base({ moves: [{ start: p('s', 'Sub'), over: p('o', 'Out Guy'), over_reason: 'bye_week', gain: 4.1, locked: false }] }));
  assert.equal(q.all.length, 1);
  assert.equal(q.all[0].kind, 'lineup');
  assert.deepEqual(q.all[0].players[0].stat, { value: '+4.1', label: 'GAIN' });
});

test('the lineup issue appears once (injury alert on a hole player is dropped)', () => {
  const q = buildDecisionQueue(base({
    moves: [{ start: p('s', 'Sub'), over: p('o', 'Out Guy'), over_reason: 'ruled_out', gain: 1, locked: false }],
    items: [item({ headline: 'Out Guy is out', route_player_id: 'o', route_player_name: 'Out Guy', route_player_injury_status: 'Out' })],
  }));
  assert.deepEqual(q.all.map((d) => d.kind), ['lineup']);
});

test('deadline this week, waiver merge, live draft ordering', () => {
  const q = buildDecisionQueue(base({
    tradeWindow: { trade_deadline_week: 9, current_week: 9, trade_deadline_passed: false },
    thisWeek: { week: 9, rows: [{ key: 'waiver', status: 'Add', tone: 'waiver', headline: 'Add', why: 'thin', cta_label: 'Open', route: 'waivers', player_id: 'w' }], next_action: { headline: 'Live', why: 'now', cta_label: 'Join', route: 'live_draft' } },
    items: [item({ headline: 'Claim W', destination: 'waivers', route_player_id: 'w', route_player_name: 'Wes Wire' })],
  }));
  assert.deepEqual(q.all.map((d) => d.kind), ['live_draft', 'deadline', 'waiver']);
});

test('caps at 3 with See all (N); free gating and empty state', () => {
  const items = Array.from({ length: 5 }, (_, i) => item({ headline: `Item ${i}`, route_player_score: 50 - i }));
  const q = buildDecisionQueue(base({ items, entitlement: { isPremium: false, hiddenCount: 2 } }));
  assert.equal(q.visible.length, 3);
  assert.equal(seeAllLabel(q, false), 'See all (5)');
  assert.deepEqual(q.proUpsell, { hidden: 2 });
  const empty = buildDecisionQueue(base({ nextGame: { week: 7, opponentName: 'Mock Mavericks' } }));
  assert.deepEqual(empty.empty, { title: 'Nothing needs you this week', detail: 'Next up: Week 7 vs Mock Mavericks' });
});

test('the waiver add carries its suggested cut only for its lead add', () => {
  const waivers = { priority_adds: [{ player_id: 'moo', drop_suggestion: { drop: { player_id: 'dw', name: 'Dead Weight', position: 'RB', team: 'BUF', action: 'drop' } } }, { player_id: 'x', drop_suggestion: null }] };
  const moo = item({ headline: 'Claim D. Mooney', destination: 'waivers', route_player_id: 'moo', route_player_name: 'Dee Mooney', route_player_position: 'WR' });
  const input = (cut: ReturnType<typeof waiverCutFor>): DecisionInput => ({ now: mon, moves: [], thisWeek: null, items: [moo], tradeWindow: null, waiverCut: cut });
  assert.equal(waiverCutFor(waivers, 'moo')?.drop.name, 'Dead Weight');
  assert.equal(waiverCutFor(waivers, 'x'), null);
  assert.equal(buildDecisionQueue(input(waiverCutFor(waivers, 'moo'))).all[0].drop?.name, 'Dead Weight');
  assert.equal(buildDecisionQueue(input(waiverCutFor(waivers, 'other'))).all[0].drop, null);
});

// The waiver flip: the server files the same waiver tile as top_priority when it is the primary recommendation and as
// waiver_opportunity when the trade tile of the full Dashboard pass outranks it. Both must name the same add.
const mck = { headline: 'Add Tanner McKee', destination: 'waivers', route_player_id: 'mck', route_player_name: 'Tanner McKee', route_player_position: 'QB' };
const tradeItem = item({ category: 'top_priority', headline: 'Get a WR', destination: 'trade_hub', presentation: { trade_package: { send: [], receive: [] } } as unknown as DecisionItem['presentation'] });
const waiverStatus = (items: DecisionItem[]) => {
  const input: DecisionInput = { now: mon, moves: [], thisWeek: null, items, tradeWindow: null };
  const decision = buildDecisionQueue(input).all.find((x) => x.kind === 'waiver') ?? null;
  return buildTodayOverview({
    lineup: { known: true, swaps: [], openSlots: 0 },
    waiver: { decision, bid: null },
    trade: { idea: null, ideasLoading: false, tradeWindow: null },
    news: { items: [], nowMs: 0 },
    nextWeek: { currentWeek: 12, byes: [] },
    playoffs: { standing: null },
    decisions: [],
  }).rows.find((r) => r.key === 'waivers')?.status;
};
test('waiver add is stable across dashboard passes (waiver_opportunity vs top_priority)', () => {
  assert.equal(waiverLeadId([item({ ...mck, category: 'top_priority' })]), 'mck');
  assert.equal(waiverLeadId([tradeItem, item({ ...mck, category: 'waiver_opportunity' })]), 'mck');
  const first = waiverStatus([item({ ...mck, category: 'top_priority' })]);
  assert.equal(first, 'Add Tanner McKee');
  assert.equal(waiverStatus([tradeItem, item({ ...mck, category: 'waiver_opportunity' })]), first);
});

test('ranking is a weighted score: a strong waiver on waiver day beats a small lineup nudge; a soon lock beats a same-size waiver', () => {
  const tue = new Date(2026, 10, 10, 12);
  const wire = item({ headline: 'Claim Q', destination: 'waivers', route_player_id: 'a', route_player_name: 'Q Ismail', route_player_score: 70 });
  const nudge = { start: p('s', 'Sub'), over: p('o', 'Out Guy'), over_reason: 'bye_week' as const, gain: 1, locked: false };
  assert.equal(buildDecisionQueue(base({ now: tue, moves: [nudge], items: [wire] })).next?.kind, 'waiver');
  const big = { ...nudge, gain: 4 };
  const mild = item({ headline: 'Claim Q', destination: 'waivers', route_player_id: 'a', route_player_name: 'Q Ismail', route_player_score: 40 });
  assert.equal(buildDecisionQueue(base({ now: mon, moves: [big], items: [mild], lockAtMs: mon.getTime() + 2 * 3_600_000 })).next?.kind, 'lineup');
  assert.equal(decisionScore({ clock: 100, size: 100, permanence: 100, doable: 100 }), 100);
  assert.equal(clockFromHours(30, 0), 60);
});
