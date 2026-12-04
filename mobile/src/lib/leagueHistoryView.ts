/**
 * League History and season Storylines as view models (parity with the web LeagueHistoryTab / LeagueStorylinesTab). Pure: the
 * server's grades and award picks arrive final, nothing is graded or ranked here; every function returns null / [] for a missing
 * field so the screen hides instead of inventing a value.
 */

import type { HistoryAsset, HistoryGrade, HistorySide, HistoryTransaction, LeagueStorylinesReport, StorylineLeader, StorylineTeam } from './api';
import { formatHistoryWhen, pickLabel } from './leagueRecapsPresentation.ts';
import { formatMoney } from './money.ts';

export function historyKicker(tx: Pick<HistoryTransaction, 'type' | 'sides'>): string {
  const sides = (tx.sides ?? []).length;
  if (tx.type === 'trade') return sides > 2 ? `${sides}-team trade` : 'Trade';
  return tx.type === 'waiver' ? 'Waiver' : 'Free agent';
}

export function assetText(asset: HistoryAsset): string {
  if (asset.kind === 'pick') return pickLabel(asset);
  const pos = asset.position ? ` (${asset.position})` : '';
  return `${asset.name || 'Unknown player'}${pos}`;
}

export interface HistorySideLine {
  rosterId: string;
  team: string;
  /** "Received" for a trade, "Added" otherwise. */
  gotLabel: string;
  got: string[];
  dropped: string[];
  faab: string | null;
}

export function historySideLines(tx: HistoryTransaction): HistorySideLine[] {
  return (tx.sides ?? []).map((side: HistorySide) => {
    const faab: string[] = [];
    if (side.faab_spent !== null && side.faab_spent > 0) faab.push(`FAAB ${formatMoney(side.faab_spent)}`);
    else if (tx.type === 'waiver' && side.faab_spent === 0) faab.push('No FAAB');
    if (side.faab_received !== null && side.faab_received > 0) faab.push(`Received FAAB ${formatMoney(side.faab_received)}`);
    return {
      rosterId: side.roster_id,
      team: side.team_name,
      gotLabel: tx.type === 'trade' ? 'Received' : 'Added',
      got: side.receives.map(assetText),
      dropped: side.drops.map(assetText),
      faab: faab.length ? faab.join(' · ') : null,
    };
  });
}

export function historyWhen(tx: Pick<HistoryTransaction, 'week' | 'timestamp'>): string {
  return formatHistoryWhen(tx.week, tx.timestamp);
}

export interface HistoryGradeRow {
  team: string;
  letter: string;
  confidence: string;
}

export interface HistoryGradeView {
  title: string;
  /** Non-null while the grade cannot be stated yet (pending / partial evidence): shown instead of letters. */
  pending: string | null;
  rows: HistoryGradeRow[];
  why: string[];
  watch: string | null;
}

const PROVISIONAL = 'Future pick value is estimated until the selection is known.';

/** The server's grade as one view: letters per side (trade) or for the pickup (waiver / FA); null when there is no grade. */
export function historyGradeView(grade: HistoryGrade | null | undefined): HistoryGradeView | null {
  if (!grade) return null;
  if (grade.kind === 'trade') {
    const sides = grade.sides ?? [];
    if (sides.length === 0) return null;
    const allPending = sides.every((s) => !s.letter || s.letter.toLowerCase() === 'pending');
    if (grade.pending || grade.partial_evidence || allPending) {
      return { title: 'Grade pending', pending: sides.map((s) => s.why).find(Boolean) || 'Future pick value is unresolved.', rows: [], why: [], watch: null };
    }
    const why = sides.map((s) => (s.why || '').replace(` ${PROVISIONAL}`, '').trim()).filter(Boolean);
    if (sides.some((s) => (s.why || '').includes('Future pick value is estimated'))) why.push(PROVISIONAL);
    return {
      title: grade.provisional ? 'Provisional trade grade' : 'Current trade grade',
      pending: null,
      rows: sides.map((s) => ({ team: s.team, letter: s.letter, confidence: s.confidence })),
      why,
      watch: null,
    };
  }
  if (!grade.letter) return null;
  if (grade.letter.toLowerCase() === 'pending') {
    return { title: 'Grade pending', pending: grade.why || 'Not enough games since the pickup to grade it.', rows: [], why: [], watch: null };
  }
  return {
    title: grade.grade_model_label || 'Current pickup grade',
    pending: null,
    rows: [{ team: grade.player || grade.team || '', letter: grade.letter, confidence: grade.confidence || '' }],
    why: grade.why ? [grade.why] : [],
    watch: grade.watch || null,
  };
}

// ---- Storylines ------------------------------------------------------------------------------------------------------

export interface StorylineCardView {
  key: string;
  kicker: string;
  question: string;
  teams: StorylineTeam[];
  player: HistoryAsset | null;
  headline: string;
  note: string | null;
  /** The history filter this card's story lives under (opens History), when it has one. */
  route: 'Trades' | 'Waivers / Free Agents' | null;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function breakdownNote(b: StorylineLeader['breakdown']): string {
  if (!b) return '';
  const bits: string[] = [];
  if (b.trade) bits.push(plural(b.trade, 'trade'));
  if (b.waiver) bits.push(plural(b.waiver, 'waiver'));
  if (b.free_agent) bits.push(plural(b.free_agent, 'FA add'));
  return bits.join(' · ');
}

/** The season's award cards in the web's order; a missing award is simply absent. */
export function storylineCards(report: LeagueStorylinesReport | null | undefined): StorylineCardView[] {
  if (!report) return [];
  const out: StorylineCardView[] = [];
  const base = { player: null, note: null, route: null } as const;
  const leader = (key: string, kicker: string, question: string, l: StorylineLeader | null, headline: (m: number) => string, note?: string) => {
    if (l) out.push({ ...base, key, kicker, question, teams: [l], headline: headline(l.metric), note: note ?? null });
  };
  const l1 = report.most_active;
  if (l1) {
    const note = [l1.tied ? 'Tied on activity count' : '', breakdownNote(l1.breakdown)].filter(Boolean).join(' · ');
    out.push({ ...base, key: 'most-active', kicker: 'Most Active', question: 'Who is driving league activity?', teams: [l1], headline: plural(l1.metric, 'move'), note: note || null });
  }
  leader('trade-market', 'Trade Market', 'Who is driving the trade market?', report.trade_market_leader, (m) => plural(m, 'completed trade'));
  const t = report.largest_trade;
  if (t) out.push({ ...base, key: 'biggest-trade', kicker: 'Biggest Trade', question: 'Which completed trade moved the most assets?', teams: t.teams.slice(0, 3), headline: `${plural(t.players, 'player')} · ${plural(t.picks, 'pick')}`, note: t.when || null, route: 'Trades' });
  const f = report.biggest_faab;
  if (f) out.push({ ...base, key: 'biggest-faab', kicker: 'Biggest FAAB', question: 'Who spent the most on a single claim?', teams: [f], player: 'name' in f.player ? (f.player as HistoryAsset) : null, headline: formatMoney(f.amount), note: f.when || null, route: 'Waivers / Free Agents' });
  leader('most-picks', 'Most Picks Acquired', 'Who collected the most future picks?', report.most_picks_acquired, (m) => `${plural(m, 'pick')} acquired`, 'Incoming picks from completed trades, not current ownership.');
  leader('roster-turnover', 'Roster Turnover', 'Which roster changed the most player assets?', report.roster_turnover, (m) => plural(m, 'player-asset change'), 'Unique players added or dropped per move. Same-player add/drop counts once.');
  leader('quietest', 'Quietest Desk', 'Who stayed out of the market?', report.quietest, (m) => plural(m, 'completed move'));
  const b = report.busiest_week;
  if (b) out.push({ ...base, key: 'busiest-week', kicker: 'Busiest Week', question: 'When was the market loudest?', teams: [], headline: `Week ${b.week}`, note: `${b.count} completed moves` });
  const m = report.most_traded_player;
  if (m) out.push({ ...base, key: 'most-traded-player', kicker: 'Most Moved Player', question: 'Which player changed hands the most?', teams: [], player: m.player, headline: plural(m.count, 'completed trade') });
  return out;
}
