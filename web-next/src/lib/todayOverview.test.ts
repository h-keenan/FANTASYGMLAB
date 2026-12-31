import assert from 'node:assert/strict';
import { test } from 'vitest';

import {
  OVERVIEW_KEYS,
  buildTodayOverview,
  byeEntries,
  isQuietRow,
  newsRelevance,
  quietLine,
  overviewAge,
  tradeDeadlineNote,
  waiverBidLine,
  waiverStealFor,
  type OverviewNewsItem,
  type TodayOverviewInput,
} from './todayOverview';

const NOW = 1_800_000_000_000;
const KEYS = ['lineup', 'waivers', 'trades', 'news', 'nextWeek', 'playoffs'];
const p = (name: string, position = 'WR') => ({ id: name.toLowerCase().replace(/\W/g, ''), name, position, team: 'KC', tier: null, injuryStatus: null, note: null, stat: null });
const swap = (out: string | null, inn: string, gain: number | null, status = 'OUT') => ({
  key: `swap-${out ?? 'slot'}`,
  out: out ? p(out) : null,
  status,
  reason: '',
  tone: 'danger' as const,
  replacement: p(inn),
  gain,
});
const standing = (over: Record<string, unknown> = {}) => ({ record: '6-4', place: '3rd of 12', playoffStatus: null, powerRank: 3, playoffOdds: '82%', projectedRecord: '10-7', tone: 'neutral' as const, ...over });
const news = (over: Partial<OverviewNewsItem> = {}): OverviewNewsItem => ({
  alert_key: 'a1',
  title: 'Reyes ruled OUT for Sunday',
  link: 'https://example.com/story',
  event_type: 'injury/status',
  read: false,
  matched_player: 'Ray Reyes',
  matched_player_id: 'rayreyes',
  matched_player_position: 'WR',
  matched_player_team: 'KC',
  matched_player_tier: null,
  roster_relationship: 'starter',
  published_ts: NOW / 1000 - 2 * 3600,
  ...over,
});

/** A quiet week: nothing to fix, nothing worth adding or sending, no news, no bye, comfortably in the playoffs. */
function quiet(over: Partial<TodayOverviewInput> = {}): TodayOverviewInput {
  return {
    lineup: { known: true, starters: [{ player_id: 's1', name: 'Sam Ortiz', on_bye: false, ruled_out: false }], swaps: [], openSlots: 0 },
    waiver: { decision: null, bid: null },
    trade: { idea: null, ideasLoading: false, tradeWindow: { trade_deadline_week: 12, current_week: 8, trade_deadline_passed: false } },
    news: { items: [], nowMs: NOW },
    nextWeek: { currentWeek: 8, byes: [] },
    playoffs: { standing: standing(), teamRank: { value: '#3', of: 12 } },
    decisions: [],
    ...over,
  };
}

function busy(): TodayOverviewInput {
  const swaps = [swap('Ray Reyes', 'Sam Ortiz', 4.2), swap('Tim Bye', 'Lou Bench', 2.5, 'BYE')];
  return {
    lineup: { known: true, starters: [{ player_id: 'rayreyes', name: 'Ray Reyes', ruled_out: true }, { player_id: 'timbye', name: 'Tim Bye', on_bye: true }], swaps, openSlots: 0 },
    waiver: { decision: { title: 'Add Jo Add', players: [p('Jo Add'), p('Kay Extra')], drop: p('Dan Drop') }, bid: 'Bid $4–$7' },
    trade: {
      idea: { title: 'Get a QB from Team Iron', send: [{ id: 'a', name: 'R. Walsh', position: 'WR', team: null, tier: null, isPick: false }], receive: [{ id: 'q1', name: 'C. Murray', position: 'QB', team: 'AZ', tier: null, isPick: false }], gain: 450, partner: 'Team Iron' },
      ideasLoading: false,
      tradeWindow: { trade_deadline_week: 12, current_week: 8, trade_deadline_passed: false },
    },
    news: { items: [news()], nowMs: NOW },
    nextWeek: {
      currentWeek: 8,
      byes: byeEntries([{ supporting_context: 'Bye Week Cover', presentation: { bye_cover: { week: 9, slot_label: 'WR1' } }, route_player_id: 'cd', route_player_name: 'Cee Dee', route_player_position: 'WR', route_player_team: 'DAL' }]),
    },
    playoffs: { standing: standing({ playoffOdds: '31%', place: '8th of 12', record: '4-6' }), teamRank: null },
    decisions: [{ kind: 'lineup', title: 'x' }, { kind: 'waiver', title: 'y' }, { kind: 'deadline', title: 'z' }, { kind: 'injury', title: 'Hurt' }, { kind: 'draft', title: 'Draft' }],
  };
}

test('quiet week: always the same six rows in order, all handled, nothing red, nothing fabricated', () => {
  const o = buildTodayOverview(quiet());
  assert.deepEqual(o.rows.map((r) => r.key), KEYS);
  assert.deepEqual(OVERVIEW_KEYS, KEYS);
  assert.deepEqual(o.rows.map((r) => r.state), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
  assert.deepEqual(o.rows.map((r) => r.status), ['All starters active', 'No adds worth it', 'Nothing worth sending', 'No news on your players', 'No byes to cover', '3rd of 12 · 6-4 · 82% playoff odds']);
  assert.equal(o.rows[2].note, 'Deadline Wk 12');
  assert.deepEqual(o.overflow, { count: 0, lead: null, leadKind: null });
  // Handled rows carry no button except Playoffs' My Team shortcut.
  assert.deepEqual(o.rows.filter((r) => r.action).map((r) => r.key), ['playoffs']);
});

test('busy week: every row says what to do, with avatars and exactly one action each', () => {
  const o = buildTodayOverview(busy());
  assert.deepEqual(o.rows.map((r) => r.key), KEYS);
  assert.deepEqual(o.rows.map((r) => r.state), ['act', 'act', 'act', 'act', 'act', 'act']);
  const [lineup, waivers, trades, newsRow, nextWeek, playoffs] = o.rows;
  assert.equal(lineup.status, '2 lineup issues');
  assert.equal(lineup.action?.label, 'Fix');
  assert.equal(lineup.players.length, 2);
  assert.equal(lineup.note, 'Start Ortiz (+4.2)');
  assert.equal(lineup.swap?.replacement?.name, 'Sam Ortiz');
  assert.equal(lineup.details.length, 2);
  assert.ok(lineup.details.every((d) => d.swap != null));
  assert.equal(waivers.status, 'Add Jo Add, drop Dan Drop');
  assert.equal(waivers.note, 'Bid $4–$7');
  assert.equal(waivers.action?.label, 'Claim');
  assert.equal(waivers.drop?.name, 'Dan Drop');
  assert.deepEqual(waivers.details.map((d) => d.text), ['Also: add Kay Extra']);
  assert.equal(trades.status, 'Get a QB from Team Iron');
  assert.equal(trades.note, '+450 value · Deadline Wk 12');
  assert.equal(trades.action?.label, 'View');
  assert.equal(trades.players[0].name, 'C. Murray');
  assert.equal(newsRow.status, 'Reyes ruled OUT for Sunday');
  assert.equal(newsRow.note, '2h ago · 1 new');
  assert.equal(newsRow.caption, 'Injury · 2h ago · 1 new');
  assert.equal(newsRow.action?.label, 'Swap');
  assert.equal(newsRow.action?.target, 'matchup');
  assert.equal(nextWeek.status, 'Dee on bye');
  assert.equal(nextWeek.note, 'Wk 9');
  assert.equal(nextWeek.action?.label, 'Plan');
  assert.equal(playoffs.state, 'act');
  assert.equal(playoffs.status, '8th of 12 · 4-6 · 31% playoff odds');
  assert.equal(playoffs.action?.label, 'My Team');
  for (const r of o.rows) {
    assert.ok(r.players.length <= 2);
    assert.ok(r.action == null || typeof r.action.label === 'string');
  }
  // Injury / draft decisions have no row: they are overflow behind See all -> GM Plan.
  assert.deepEqual(o.overflow, { count: 2, lead: 'Hurt', leadKind: 'injury' });
});

test('lineup uses the shared lock rule: a starter whose game started is information, not an issue', () => {
  const locked = { player_id: 'l1', name: 'Locked Guy', ruled_out: true, game_started: true, game_locked: true };
  const fixable = { player_id: 'l2', name: 'Fix Guy', ruled_out: true, game_started: false };
  const quietLocked = buildTodayOverview(quiet({ lineup: { known: true, starters: [locked], swaps: [], openSlots: 0 } }));
  assert.equal(quietLocked.rows[0].state, 'ok');
  assert.equal(quietLocked.rows[0].status, 'All starters active');
  const one = buildTodayOverview(quiet({ lineup: { known: true, starters: [locked, fixable], swaps: [], openSlots: 0 } }));
  assert.equal(one.rows[0].status, '1 lineup issue');
  // The same starter in the lineup and in a swap counts once; an open slot counts too.
  const both = buildTodayOverview(quiet({ lineup: { known: true, starters: [{ player_id: 'fixguy', name: 'Fix Guy', ruled_out: true }], swaps: [swap('Fix Guy', 'Sam Ortiz', 3), swap(null, 'Bo Bench', null)], openSlots: 1 } }));
  assert.equal(both.rows[0].status, '2 lineup issues');
});

test('data unavailable: rows never disappear, they go muted with a one-line reason', () => {
  const o = buildTodayOverview({
    unavailable: 'Connect your Sleeper account to see this.',
    lineup: { known: false, unavailableReason: null, swaps: [], openSlots: 0 },
    waiver: { decision: null, bid: null },
    trade: { idea: null, ideasLoading: true, tradeWindow: null },
    news: { items: null, nowMs: NOW },
    nextWeek: { currentWeek: null, byes: [] },
    playoffs: { standing: null },
    decisions: [],
  });
  assert.deepEqual(o.rows.map((r) => r.key), KEYS);
  assert.ok(o.rows.every((r) => r.state === 'muted'));
  assert.ok(o.rows.every((r) => r.action == null && r.players.length === 0));
  assert.equal(o.rows[0].status, 'Connect your Sleeper account to see this.');
  assert.equal(o.rows[3].status, 'News unavailable right now');
  assert.equal(o.rows[5].status, 'Standings not available yet');

  const partial = buildTodayOverview(quiet({ lineup: { known: false, unavailableReason: 'Lineup unavailable right now', swaps: [], openSlots: 0 }, trade: { idea: null, ideasLoading: true, tradeWindow: null }, nextWeek: { currentWeek: null, byes: [] } }));
  assert.deepEqual(partial.rows.map((r) => r.state), ['muted', 'ok', 'muted', 'ok', 'muted', 'ok']);
  assert.equal(partial.rows[0].status, 'Lineup unavailable right now');
  assert.equal(partial.rows[2].status, 'Looking for trade ideas');
  assert.equal(partial.rows[4].status, 'No NFL week in progress');
});

test('trades: a failed full pass says so (never "Looking" forever, never a false "Nothing worth sending")', () => {
  const failed = buildTodayOverview(quiet({ trade: { idea: null, ideasLoading: true, ideasFailed: true, tradeWindow: null } }));
  assert.equal(failed.rows[2].status, "Couldn't check trade ideas");
  assert.equal(failed.rows[2].state, 'muted');
});

test('trades: deadline passed is a muted status with no button; clinched and eliminated playoffs never go red', () => {
  const passed = buildTodayOverview(quiet({ trade: { idea: busy().trade.idea, ideasLoading: false, tradeWindow: { trade_deadline_week: 8, current_week: 9, trade_deadline_passed: true } } }));
  assert.equal(passed.rows[2].status, 'Trade deadline passed');
  assert.equal(passed.rows[2].action, null);
  assert.equal(tradeDeadlineNote({ trade_deadline_week: 8, current_week: 8, trade_deadline_passed: false }), 'Deadline this week (Wk 8)');
  assert.equal(tradeDeadlineNote(null), null);
  const clinched = buildTodayOverview(quiet({ playoffs: { standing: standing({ tone: 'positive', playoffOdds: 'Clinched' }) } }));
  assert.equal(clinched.rows[5].state, 'ok');
  assert.ok(clinched.rows[5].status.includes('Clinched a playoff spot'));
  const out = buildTodayOverview(quiet({ playoffs: { standing: standing({ tone: 'risk', playoffOdds: 'Out' }) } }));
  assert.equal(out.rows[5].state, 'muted');
  assert.ok(out.rows[5].status.includes('Out of the playoff race'));
  for (const r of [...clinched.rows, ...out.rows, ...buildTodayOverview(busy()).rows]) assert.ok(['ok', 'act', 'muted'].includes(r.state));
});

test('news: the newest item about your players wins; league-wide headlines never count; a bench story reads Read', () => {
  const older = news({ alert_key: 'old', title: 'Older', published_ts: NOW / 1000 - 5 * 86400, matched_player_id: 'x1' });
  const bench = news({ alert_key: 'b', title: 'Backup gets a role', roster_relationship: 'bench', event_type: 'role/depth chart', published_ts: NOW / 1000 - 600, matched_player_id: 'b1', matched_player: 'Ben Bench' });
  const leagueWide = news({ alert_key: 'lw', title: 'League news', matched_player_id: null, matched_player: null, roster_relationship: null, published_ts: NOW / 1000 - 10 });
  const o = buildTodayOverview(quiet({ news: { items: [older, leagueWide, bench], nowMs: NOW } }));
  assert.equal(o.rows[3].status, 'Backup gets a role');
  assert.equal(o.rows[3].action?.label, 'Read');
  assert.equal(o.rows[3].action?.link, 'https://example.com/story');
  assert.equal(o.rows[3].note, '10m ago · 2 new');
  assert.equal(buildTodayOverview(quiet({ news: { items: [leagueWide], nowMs: NOW } })).rows[3].status, 'No news on your players');
  assert.equal(overviewAge(NOW / 1000 - 30, NOW), 'just now');
  assert.equal(overviewAge(null, NOW), null);
});

test('waiverBidLine: FAAB range, flat bid, priority leagues, or nothing', () => {
  const src = (faab: object | null, faab_enabled = true) => ({ priority_adds: [{ player_id: 'a', faab: faab as never }], faab_enabled });
  assert.equal(waiverBidLine(src({ low_bid: 4, high_bid: 7, dollars_known: true }), 'a'), 'Bid $4–$7');
  assert.equal(waiverBidLine(src({ low_bid: 5, high_bid: 5, dollars_known: true }), 'a'), 'Bid $5');
  assert.equal(waiverBidLine(src({ low_bid: 0, high_bid: 0, dollars_known: false, applicable: false, waiver_mode: 'rolling' }, false), 'a'), 'Claim by waiver priority');
  assert.equal(waiverBidLine(src(null), 'a'), null);
  assert.equal(waiverBidLine(src(null), 'zzz'), null);
  assert.equal(waiverBidLine(null, 'a'), null);
});

test('byeEntries reads only Bye Week Cover items and names the starter', () => {
  const entries = byeEntries([
    { supporting_context: 'Waiver', presentation: { bye_cover: { week: 9 } } },
    { supporting_context: 'bye week cover', presentation: { bye_cover: { week: 'x' } } },
    { supporting_context: 'Bye Week Cover', presentation: { bye_cover: { week: 9, slot_label: 'WR1' } }, route_player_id: 'cd', route_player_name: 'Cee Dee' },
  ]);
  assert.deepEqual(entries.map((e) => [e.week, e.slot, e.player?.name]), [[9, 'WR1', 'Cee Dee']]);
  // A bye two weeks out is not "next week".
  const far = buildTodayOverview(quiet({ nextWeek: { currentWeek: 7, byes: entries } }));
  assert.equal(far.rows[4].state, 'ok');
});

test('tile fields: lineup, playoffs, next week, waiver and trade carry only real data', () => {
  const rosterStarters = [{ player_id: 'a', name: 'Al A', position: 'QB' }, { player_id: 'b', name: 'Bo B', position: 'RB' }, { player_id: 'c', name: 'Cy C' }, { player_id: 'd', name: 'Di D' }, { player_id: 'e', name: 'Ed E' }];
  const q = buildTodayOverview(quiet({ lineup: { known: true, swaps: [], openSlots: 0, roster: rosterStarters } }));
  const lineup = q.rows.find((r) => r.key === 'lineup')!;
  assert.equal(lineup.big, '5/5');
  assert.equal(lineup.caption, 'starters active');
  assert.equal(lineup.faces.length, 4);
  assert.equal(lineup.facesMore, 1);
  // No starter list: no invented count.
  assert.equal(buildTodayOverview(quiet()).rows[0].big, 'All');
  // Playoffs: big standing, league size + record, the ring is the real odds; no clinch note is invented.
  const po = q.rows.find((r) => r.key === 'playoffs')!;
  assert.equal(po.big, '3rd');
  assert.equal(po.caption, 'of 12 · 6-4');
  assert.equal(po.ring, 82);
  assert.equal(po.reason, null);
  const b = buildTodayOverview(busy());
  const byKey = (k: string) => b.rows.find((r) => r.key === k)!;
  assert.equal(byKey('lineup').big, '2 to fix');
  assert.equal(byKey('lineup').caption, null);
  assert.ok(byKey('lineup').reason);
  assert.equal(byKey('nextWeek').big, '1');
  assert.equal(byKey('nextWeek').caption, 'bye in Wk 9');
  assert.equal(byKey('waivers').chip, 'Bid $4–$7');
  assert.equal(byKey('waivers').caption, 'WR · KC');
  assert.equal(byKey('trades').partner, 'Team Iron');
  assert.equal(byKey('trades').chip, '+450 value');
  assert.deepEqual(byKey('trades').give.map((x) => x.name), ['R. Walsh']);
  assert.deepEqual(byKey('trades').get.map((x) => x.name), ['C. Murray']);
  // An unavailable tile has no figure to draw.
  const muted = buildTodayOverview(quiet({ playoffs: { standing: null }, lineup: { known: false, swaps: [], openSlots: 0 } }));
  assert.equal(muted.rows.find((r) => r.key === 'playoffs')!.big, null);
  assert.equal(muted.rows.find((r) => r.key === 'lineup')!.big, null);
});


test('waiverStealFor: only a server-flagged free agent is a steal', () => {
  const add = (over: Record<string, unknown>) => ({ player_id: 'a', name: 'Jo Add', position: 'WR', team: 'KC', tier: null, acquisition: 'free_agent_now', steal_available: true, ...over });
  assert.equal(waiverStealFor({ priority_adds: [add({})] })?.name, 'Jo Add');
  assert.equal(waiverStealFor({ priority_adds: [add({ steal_available: false })] }), null);
  assert.equal(waiverStealFor({ priority_adds: [add({ acquisition: 'on_waivers' })] }), null);
  assert.equal(waiverStealFor({ priority_adds: [add({ acquisition: 'unknown' })] }), null);
  assert.equal(waiverStealFor({ priority_adds: [add({ acquisition: 'locked_until_waivers' })] }), null);
  assert.equal(waiverStealFor({ priority_adds: [add({ acquisition: undefined })] }), null);
  assert.equal(waiverStealFor(null), null);
});

test('Today waiver tile: a steal shows "Steal available now" with Add now, and no steal leaves the claim tile alone', () => {
  const decision = { title: 'Add', players: [p('Jo Add')], drop: p('Dan Drop') };
  const steal = { id: 'joadd', name: 'Jo Add', position: 'WR', team: 'KC', tier: null };
  const lead = buildTodayOverview(quiet({ waiver: { decision, bid: 'Bid $4–$7', steal } })).rows[1];
  assert.equal(lead.status, 'Steal available now: add Jo Add, drop Dan Drop');
  assert.equal(lead.chip, 'Free agent · add now');
  assert.equal(lead.action?.label, 'Add now');
  assert.equal(lead.state, 'act');
  assert.ok(!/bid/i.test(`${lead.note} ${lead.chip}`));
  const other = buildTodayOverview(quiet({ waiver: { decision, bid: 'Bid $4–$7', steal: { ...steal, id: 'zed', name: 'Zed Free' } } })).rows[1];
  assert.equal(other.status, 'Steal available now: add Zed Free');
  assert.equal(other.drop, null);
  assert.deepEqual(other.details.map((d) => d.text), ['Also: add Jo Add']);
  const none = buildTodayOverview(quiet({ waiver: { decision, bid: 'Bid $4–$7', steal: null } })).rows[1];
  assert.equal(none.action?.label, 'Claim');
  assert.equal(none.chip, 'Bid $4–$7');
  const idle = buildTodayOverview(quiet({ waiver: { decision: null, bid: null, steal: null } })).rows[1];
  assert.equal(idle.status, 'No adds worth it');
});

test('quiet rows: nothing-to-draw tiles are flagged so they render compact; rows with a figure/player stay full', () => {
  const o = buildTodayOverview(quiet({ waiver: { decision: { title: 'Add', players: [p('Jo Add')], drop: null }, bid: null } }));
  const byKey = Object.fromEntries(o.rows.map((r) => [r.key, r]));
  assert.equal(isQuietRow(byKey.waivers), false);
  assert.equal(isQuietRow(byKey.playoffs), false);
  assert.equal(isQuietRow({ ...byKey.news, players: [] }), true);
  assert.equal(isQuietRow(byKey.trades), true);
  assert.equal(quietLine({ ...byKey.trades, status: 'Nothing worth sending', caption: 'Deadline Wk 12' }), 'Nothing worth sending · Deadline Wk 12');
  assert.equal(quietLine({ ...byKey.news, status: 'No news' }), 'No news');
});

test('the waiver row reads the Waiver Board: never "No adds worth it" while the board has a stash, streamer or block', () => {
  const board = { playerId: 'cuff', name: 'Back Up', category: 'stashes' as const, text: 'Stash: add Back Up, drop Tutu Atwell', summary: 'No needs, 2 stashes, 1 streamer' };
  const row = buildTodayOverview(quiet({ waiver: { decision: null, bid: null, steal: null, board } })).rows[1];
  assert.equal(row.status, 'Stash: add Back Up, drop Tutu Atwell');
  assert.equal(row.state, 'act');
  assert.equal(row.reason, 'No needs, 2 stashes, 1 streamer');
  assert.equal(row.action?.playerId, 'cuff');
  assert.equal(buildTodayOverview(quiet({ waiver: { decision: null, bid: null, steal: null, board: null } })).rows[1].status, 'No adds worth it');
});

test('the waiver row never says "No adds worth it" before the waivers read answered, or when it failed', () => {
  const none = { decision: null, bid: null, steal: null, board: null };
  const pending = buildTodayOverview(quiet({ waiver: { ...none, readState: 'pending' as const } })).rows[1];
  assert.equal(pending.status, 'Checking the waiver board');
  assert.equal(pending.state, 'muted');
  const failed = buildTodayOverview(quiet({ waiver: { ...none, readState: 'unavailable' as const } })).rows[1];
  assert.equal(failed.status, 'Waiver board unavailable right now');
  assert.equal(failed.state, 'muted');
  // An answered read with nothing on the board is the one honest "no adds".
  assert.equal(buildTodayOverview(quiet({ waiver: { ...none, readState: 'ready' as const } })).rows[1].status, 'No adds worth it');
  // A best move wins over every read state.
  const board = { playerId: 'cuff', name: 'Back Up', category: 'stashes' as const, text: 'Stash: add Back Up', summary: 's' };
  assert.equal(buildTodayOverview(quiet({ waiver: { ...none, board, readState: 'pending' as const } })).rows[1].status, 'Stash: add Back Up');
});

test('a partial waivers answer (no priority_adds) reads as no adds instead of crashing', () => {
  const partial = {} as unknown as Parameters<typeof waiverStealFor>[0];
  assert.equal(waiverStealFor(partial), null);
  assert.equal(waiverBidLine(partial as unknown as Parameters<typeof waiverBidLine>[0], 'x'), null);
});

test('news tile says why the story matters from roster_relationship, and nothing when it is missing', () => {
  const build = (over: Partial<OverviewNewsItem>) => buildTodayOverview(quiet({ news: { items: [news(over)], nowMs: NOW } })).rows.find((r) => r.key === 'news')!;
  assert.equal(build({ roster_relationship: 'starter', matched_player_position: 'QB' }).reason, 'Your starting QB');
  assert.equal(build({ roster_relationship: 'bench', matched_player_position: 'RB' }).reason, 'Your bench RB');
  assert.equal(build({ roster_relationship: 'taxi', matched_player_position: 'WR' }).reason, 'Your taxi squad WR');
  assert.equal(build({ roster_relationship: 'ir', matched_player_position: 'TE' }).reason, 'Your TE on injured reserve');
  assert.equal(build({ roster_relationship: 'starter', matched_player_position: null }).reason, 'Your starter');
  assert.equal(newsRelevance(null, 'QB'), null);
});

test('an imported league has no waiver board: the row says so as is, never "unavailable right now" or "No adds worth it"', () => {
  const o = buildTodayOverview(quiet({ waiver: { decision: null, bid: null, readState: 'unavailable', unavailableReason: 'Not available for ESPN leagues.' } }));
  const row = o.rows.find((r) => r.key === 'waivers')!;
  assert.equal(row.state, 'muted');
  assert.equal(row.status, 'Not available for ESPN leagues.');
});
