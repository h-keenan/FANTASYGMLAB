import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ALSO_TODAY_KEYS, alsoToday, buildDoThisFirst, foldedKeys, moreToday } from './todayFirst.ts';
import { buildTodayOverview, byeEntries, type TodayOverviewInput } from './todayOverview.ts';
import type { Decision } from './decisionQueue';

const NOW = 1_800_000_000_000;
const p = (name: string, position = 'WR') => ({ id: name.toLowerCase().replace(/\W/g, ''), name, position, team: 'KC', tier: null, injuryStatus: null, note: null, stat: null });
const swap = (out: string, inn: string, gain: number, status = 'OUT') => ({ key: `swap-${out}`, out: p(out), status, reason: '', tone: 'danger' as const, replacement: p(inn), gain });
const standing = { record: '4-6', place: '8th of 12', playoffStatus: null, powerRank: 3, playoffOdds: '31%', projectedRecord: null, tone: 'neutral' as const };

function busy(over: Partial<TodayOverviewInput> = {}): TodayOverviewInput {
  return {
    lineup: { known: true, starters: [{ player_id: 'rayreyes', name: 'Ray Reyes', ruled_out: true }, { player_id: 'timbye', name: 'Tim Bye', on_bye: true }], swaps: [swap('Ray Reyes', 'Sam Ortiz', 4.2), swap('Tim Bye', 'Lou Bench', 2.5, 'BYE')], openSlots: 0 },
    waiver: { decision: { title: 'Add Jo Add', players: [p('Jo Add')], drop: p('Dan Drop') }, bid: 'Bid $4–$7' },
    trade: {
      idea: { title: 'Get a QB', send: [{ id: 'a', name: 'R. Walsh', position: 'WR', team: null, tier: null, isPick: false }], receive: [{ id: 'q1', name: 'C. Murray', position: 'QB', team: 'AZ', tier: null, isPick: false }], gain: 450, partner: 'Team Iron' },
      ideasLoading: false,
      tradeWindow: { trade_deadline_week: 12, current_week: 8, trade_deadline_passed: false },
    },
    news: {
      items: [{ alert_key: 'a1', title: 'Reyes ruled OUT for Sunday', link: null, event_type: 'injury/status', read: false, matched_player: 'Ray Reyes', matched_player_id: 'rayreyes', matched_player_position: 'WR', matched_player_team: 'KC', matched_player_tier: null, roster_relationship: 'starter', published_ts: NOW / 1000 - 2 * 3600 }],
      nowMs: NOW,
    },
    nextWeek: { currentWeek: 8, byes: byeEntries([]) },
    playoffs: { standing, teamRank: null },
    decisions: [],
    ...over,
  };
}

/** A minimal ranked decision (the fields the hero and rows read). */
function decision(kind: Decision['kind'], over: Record<string, unknown> = {}): Decision {
  return { key: kind, kind, title: `${kind} title`, summary: null, why: 'Because.', players: [], drop: null, swaps: [], primary: { label: 'Open', target: 'gm_plan', playerId: null }, ...over } as unknown as Decision;
}

test('buildDoThisFirst: null for an empty queue', () => {
  assert.equal(buildDoThisFirst({ all: [] }, buildTodayOverview(busy())), null);
});

test('buildDoThisFirst: a lineup decision is the two-face hero with the gain, and carries the lineup status as its note', () => {
  const overview = buildTodayOverview(busy());
  const first = buildDoThisFirst({ all: [decision('lineup', { swaps: [swap('Ray Reyes', 'Sam Ortiz', 4.2)] }), decision('waiver')] }, overview);
  assert.ok(first);
  assert.equal(first.kind, 'lineup');
  assert.equal(first.lineup?.view.title, 'Start S. Ortiz over R. Reyes');
  assert.equal(first.lineup?.view.gainText, '+4.2');
  assert.equal(first.note, overview.rows[0].status);
  assert.equal(first.bidLine, null);
});

test('buildDoThisFirst: a waiver decision carries the waiver row bid as money, never a lineup hero', () => {
  const overview = buildTodayOverview(busy());
  const first = buildDoThisFirst({ all: [decision('waiver', { players: [p('Jo Add')] })] }, overview);
  assert.ok(first);
  assert.equal(first.lineup, null);
  assert.equal(first.bidLine, overview.rows[1].chip);
  assert.equal(first.view.bid?.value, '$4–$7');
  assert.equal(first.note, null);
});

test('alsoToday: waiver add (bid chip), trade (value chip) and news, in model order, with faces and one short line each', () => {
  const rows = alsoToday(buildTodayOverview(busy()), 'lineup');
  assert.deepEqual(rows.map((r) => r.key), ['lineup', 'waivers', 'trades', 'news']);
  const [, waiver, trade, news] = rows;
  assert.equal(waiver.title, 'Add J. Add');
  assert.equal(waiver.chip?.kind, 'bid');
  assert.equal(waiver.chip?.label, 'Bid $4–$7');
  assert.equal(waiver.players.length, 1);
  assert.equal(trade.title, 'Trade with Team Iron');
  assert.equal(trade.chip?.kind, 'value');
  assert.equal(trade.chip?.value, 450);
  assert.equal(trade.players.length, 2);
  assert.equal(news.title, 'Reyes ruled OUT for Sunday');
  assert.equal(news.sub, 'Injury · 2h ago · 1 new');
  assert.equal(news.chip, null);
});

test('alsoToday: the hero carries its own action (a waiver hero drops the waiver row); the lineup row stays only when more swaps sit behind it', () => {
  const overview = buildTodayOverview(busy());
  assert.deepEqual(alsoToday(overview, 'waiver').map((r) => r.key), ['lineup', 'trades', 'news']);
  const lineupHero = alsoToday(overview, 'lineup')[0];
  assert.equal(lineupHero.key, 'lineup');
  assert.equal(lineupHero.title, overview.rows[0].status);
  const oneSwap = buildTodayOverview(busy({ lineup: { known: true, starters: [{ player_id: 'rayreyes', name: 'Ray Reyes', ruled_out: true }], swaps: [swap('Ray Reyes', 'Sam Ortiz', 4.2)], openSlots: 0 } }));
  assert.deepEqual(alsoToday(oneSwap, 'lineup').map((r) => r.key), ['waivers', 'trades', 'news']);
});

test('alsoToday: handled or unavailable rows are never listed (they keep their own quiet tiles)', () => {
  const quiet = buildTodayOverview({ ...busy(), lineup: { known: true, swaps: [], openSlots: 0 }, waiver: { decision: null, bid: null }, trade: { idea: null, ideasLoading: false, tradeWindow: null }, news: { items: [], nowMs: NOW } });
  assert.deepEqual(alsoToday(quiet), []);
  assert.equal(foldedKeys(quiet).size, 0);
});

test('foldedKeys: every act row the hero or an Also today row carries is folded; nothing folded is left without a home', () => {
  const overview = buildTodayOverview(busy());
  const heroLineupOnlyOneSwap = buildTodayOverview(busy({ lineup: { known: true, starters: [], swaps: [swap('Ray Reyes', 'Sam Ortiz', 4.2)], openSlots: 0 } }));
  assert.deepEqual([...foldedKeys(heroLineupOnlyOneSwap, 'lineup')].sort(), ['lineup', 'news', 'trades', 'waivers']);
  assert.deepEqual([...foldedKeys(overview, 'waiver')].sort(), ['lineup', 'news', 'trades', 'waivers']);
  for (const k of foldedKeys(overview, null)) assert.ok((ALSO_TODAY_KEYS as readonly string[]).includes(k));
});

test('no em-dash in any user-facing line', () => {
  const overview = buildTodayOverview(busy());
  const text = JSON.stringify(alsoToday(overview));
  assert.ok(!text.includes('—'));
});

test('moreToday: Playoffs and Next week as phone rows with chips from data the rows already carry', () => {
  const rows = moreToday(buildTodayOverview(busy()));
  assert.deepEqual(rows.map((r) => r.key), ['playoffs', 'nextWeek']);
  for (const r of rows) assert.ok(r.title && r.parts.length === 1 && r.players.length === 0);
});
