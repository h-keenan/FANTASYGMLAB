// Run with: node --experimental-strip-types --test src/lib/beginnerWeekly.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createBeginnerAnalytics } from './beginnerWeeklyAnalytics.ts';
import { buildBeginnerWeekly, showsBeginnerWeekly, overviewTermKeys } from './beginnerWeekly.ts';
import { BEGINNER_TERM_KEYS, GLOSSARY } from './glossary.ts';
import { experienceCopy } from './experienceCopy.ts';

const row = (key: string, state: string, rest: Record<string, unknown> = {}) =>
  ({ key, label: key, state, status: '', note: null, players: [], big: null, caption: null, ring: null, chip: null, reason: null, faces: [], facesMore: 0, give: [], get: [], partner: null, drop: null, swap: null, action: null, details: [], ...rest }) as never;
const overview = (rows: unknown[]) => ({ rows, overflow: { count: 0, lead: null, leadKind: null } }) as never;

test('builds lineup, waivers, matchup in order; skips what has no data', () => {
  const swap = { key: 's', out: { id: '1', name: 'Tyler Williams' }, status: 'BYE', reason: '', tone: 'warning', replacement: { id: '2', name: 'Jaxon Vele' }, gain: 1 };
  const waiver = row('waivers', 'act', { players: [{ id: '7', name: 'Jordan Smith', position: 'RB', team: 'DAL', tier: null }], action: { label: 'Claim', target: 'waivers', playerId: '7' } });
  const items = buildBeginnerWeekly({ overview: overview([row('lineup', 'act', { status: '1 lineup issue', swap }), waiver]), matchup: { week: 3, opponentName: 'Rocket' } });
  assert.deepEqual(items.map((i) => i.key), ['lineup', 'waivers', 'matchup']);
  assert.equal(items[0].title, 'Start J. Vele over T. Williams');
  assert.match(items[0].why, /on a bye this week/);
  assert.equal(items[1].title, 'Check J. Smith on waivers');
  assert.deepEqual(buildBeginnerWeekly({ overview: overview([row('lineup', 'muted'), row('waivers', 'muted')]), matchup: null }), []);
  assert.deepEqual(buildBeginnerWeekly({ overview: null, matchup: null }), []);
});

test('visibility: beginner and new_to_fantasy only, same as experienceCopy.isBeginner', () => {
  for (const level of ['new_to_fantasy', 'beginner', 'advanced', null] as const) {
    assert.equal(showsBeginnerWeekly(level), experienceCopy(level).isBeginner);
  }
  assert.equal(showsBeginnerWeekly(undefined), false);
});

test('glossary has 10-15 one-line terms and the tile term map only uses real keys', () => {
  assert.ok(BEGINNER_TERM_KEYS.length >= 10 && BEGINNER_TERM_KEYS.length <= 15);
  for (const k of BEGINNER_TERM_KEYS) assert.ok(GLOSSARY[k].definition.endsWith('.'));
  for (const key of ['lineup', 'waivers', 'trades', 'news', 'nextWeek', 'playoffs']) {
    for (const t of overviewTermKeys({ key, state: 'act', chip: 'Bid $3' } as never)) assert.ok(t in GLOSSARY);
  }
  assert.deepEqual(overviewTermKeys({ key: 'waivers', state: 'act', chip: 'Bid $3' } as never), ['waivers', 'faab']);
  assert.deepEqual(overviewTermKeys({ key: 'waivers', state: 'act', chip: null } as never), ['waivers']);
});

test('analytics sends fixed ids only', () => {
  const calls: unknown[][] = [];
  const a = createBeginnerAnalytics((...args) => calls.push(args));
  a.trackWeeklyViewed(['lineup', 'matchup']);
  a.trackWeeklyViewed(['lineup', 'matchup']);
  a.trackWeeklyItemTapped('lineup');
  a.trackTermHelpOpened(['flex']);
  assert.deepEqual(calls, [
    ['beginner_weekly', 'viewed', { props: { item_kind: 'lineup,matchup' } }],
    ['beginner_weekly', 'item_tapped', { props: { item_kind: 'lineup' } }],
    ['term_help', 'opened', { props: { item_kind: 'flex' } }],
  ]);
});

test('twin identity with web-next', () => {
  for (const f of ['beginnerWeekly.ts', 'beginnerWeeklyAnalytics.ts', 'fantasyTerms.ts', 'beginnerAnalytics.ts']) {
    assert.equal(readFileSync(join(process.cwd(), 'src/lib', f), 'utf8'), readFileSync(join(process.cwd(), '../web-next/src/lib', f), 'utf8'));
  }
});
