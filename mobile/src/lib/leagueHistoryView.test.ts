import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { assetText, historyGradeView, historyKicker, historySideLines, storylineCards } from './leagueHistoryView.ts';

const asset = (over: Record<string, unknown> = {}) => ({ kind: 'player', player_id: '1', name: 'Bijan Hall', position: 'RB', team: 'ATL', label: '', known: true, ...over }) as never;
const side = (over: Record<string, unknown> = {}) => ({ roster_id: '1', team_name: 'Goats', owner_handle: '', avatar_url: '', receives: [asset()], drops: [], faab_spent: null, faab_received: null, ...over }) as never;

describe('history rows', () => {
  it('names a trade, a multi-team trade, a waiver and a free agent', () => {
    assert.equal(historyKicker({ type: 'trade', sides: [side(), side()] }), 'Trade');
    assert.equal(historyKicker({ type: 'trade', sides: [side(), side(), side()] }), '3-team trade');
    assert.equal(historyKicker({ type: 'waiver', sides: [side()] }), 'Waiver');
    assert.equal(historyKicker({ type: 'free_agent', sides: [side()] }), 'Free agent');
  });
  it('writes assets and picks', () => {
    assert.equal(assetText(asset()), 'Bijan Hall (RB)');
    assert.equal(assetText(asset({ kind: 'pick', season: '2027', round: 1 })), '2027 Round 1');
  });
  it('lists what each side got and dropped, with FAAB only when real', () => {
    const tx = { transaction_id: 't', season: '2026', league_id: 'L', week: 3, timestamp: 0, type: 'waiver', draft_picks: [], sides: [side({ drops: [asset({ name: 'Old Guy' })], faab_spent: 12 })], grade: null } as never;
    const [line] = historySideLines(tx);
    assert.equal(line.gotLabel, 'Added');
    assert.deepEqual(line.dropped, ['Old Guy (RB)']);
    assert.equal(line.faab, 'FAAB $12');
    const none = historySideLines({ ...(tx as object), sides: [side()] } as never)[0];
    assert.equal(none.faab, null);
  });
});

describe('history grades', () => {
  it('is null with no grade', () => {
    assert.equal(historyGradeView(null), null);
    assert.equal(historyGradeView(undefined), null);
  });
  it('shows letters per side for a graded trade, and the provisional note once', () => {
    const view = historyGradeView({ kind: 'trade', pending: false, provisional: true, sides: [{ team: 'A', letter: 'B+', tone: 'good', confidence: 'High', why: 'Won on value. Future pick value is estimated until the selection is known.' }, { team: 'B', letter: 'C', tone: 'neutral', confidence: 'Medium', why: 'Lost value.' }] } as never)!;
    assert.equal(view.title, 'Provisional trade grade');
    assert.deepEqual(view.rows.map((r) => r.letter), ['B+', 'C']);
    assert.equal(view.why.filter((w) => w.startsWith('Future pick value')).length, 1);
  });
  it('says pending instead of letters while the grade is unresolved', () => {
    const view = historyGradeView({ kind: 'trade', pending: true, sides: [{ team: 'A', letter: 'Pending', tone: '', confidence: '', why: 'Picks not used yet.' }] } as never)!;
    assert.equal(view.pending, 'Picks not used yet.');
    assert.deepEqual(view.rows, []);
  });
  it('grades a pickup and hides a pickup with no letter', () => {
    const view = historyGradeView({ kind: 'waiver', pending: false, player: 'Add Guy', letter: 'A-', confidence: 'High', why: 'Starting.', watch: 'Bye week 9' } as never)!;
    assert.equal(view.rows[0].letter, 'A-');
    assert.equal(view.watch, 'Bye week 9');
    assert.equal(historyGradeView({ kind: 'waiver', pending: false } as never), null);
  });
});

describe('storyline cards', () => {
  const team = { roster_id: '1', team_name: 'Goats', owner_handle: '', avatar_url: '' };
  it('is empty with no report', () => {
    assert.deepEqual(storylineCards(null), []);
  });
  it('builds only the awards the report has, in order', () => {
    const cards = storylineCards({
      season: '2026',
      transaction_count: 10,
      most_active: { ...team, metric: 1, tied: true, breakdown: { trade: 1, waiver: 0, free_agent: 0 } },
      trade_market_leader: null,
      most_picks_acquired: null,
      roster_turnover: null,
      largest_trade: { transaction_id: 't', week: 2, timestamp: 0, when: 'Week 2', teams: [team], players: 3, picks: 1, assets: 4 },
      biggest_faab: null,
      quietest: null,
      busiest_week: { week: 5, count: 9 },
      most_traded_player: null,
    } as never);
    assert.deepEqual(cards.map((c) => c.key), ['most-active', 'biggest-trade', 'busiest-week']);
    assert.equal(cards[0].headline, '1 move');
    assert.equal(cards[0].note, 'Tied on activity count · 1 trade');
    assert.equal(cards[1].headline, '3 players · 1 pick');
    assert.equal(cards[1].route, 'Trades');
    assert.equal(cards[2].note, '9 completed moves');
  });
  it('drops a biggest-FAAB card player when the server sent an empty object', () => {
    const cards = storylineCards({ season: '2026', transaction_count: 1, biggest_faab: { ...team, amount: 30, transaction_id: 't', week: 1, timestamp: 0, when: '', player: {} } } as never);
    assert.equal(cards[0].player, null);
    assert.equal(cards[0].headline, '$30');
  });
});
