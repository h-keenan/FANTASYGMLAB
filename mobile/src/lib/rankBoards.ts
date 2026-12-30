/**
 * The five rank boards under the League Rankings list (Franchise Value, Draft Capital, Starter Quality, Bench Depth, Roster
 * Age), each a collapsed module like the website's RankBoardSection. Titles, notes and score labels are the website's wording
 * (web-next/src/lib/leagueRankingsPresentation.ts RANK_BOARD_CONFIG). Pure: orders and words figures the server already
 * computed; a missing figure is left out, never invented. Sentence case, middle dots, no em-dashes.
 */

export type RankBoardKey = 'franchise' | 'draft_capital' | 'starter' | 'bench' | 'age';

/** The order the boards sit in on the page. */
export const RANK_BOARD_ORDER: readonly RankBoardKey[] = ['franchise', 'draft_capital', 'starter', 'bench', 'age'];

/** How many teams a board shows before "Show all". */
export const BOARD_PREVIEW_COUNT = 3;

export interface RankBoardTeam {
  roster_id: string;
  team_name: string | null;
  owner_name: string | null;
  avatar_url?: string | null;
  power_rank: number | null;
  power_rank_tied: boolean;
  franchise_rank: number | null;
  franchise_rank_tied: boolean;
  franchise_score?: number | null;
  draft_capital_rank: number | null;
  draft_capital_rank_tied: boolean;
  draft_capital_score?: number | null;
  pick_count?: number | null;
  first_rounders?: number | null;
  starter_rank: number | null;
  starter_rank_tied: boolean;
  starter_score?: number | null;
  bench_rank: number | null;
  bench_rank_tied: boolean;
  bench_score?: number | null;
  age_rank: number | null;
  age_rank_tied: boolean;
  average_age: number | null;
}

type RankField = 'franchise_rank' | 'draft_capital_rank' | 'starter_rank' | 'bench_rank' | 'age_rank';
type TiedField = 'franchise_rank_tied' | 'draft_capital_rank_tied' | 'starter_rank_tied' | 'bench_rank_tied' | 'age_rank_tied';
type ScoreField = 'franchise_score' | 'draft_capital_score' | 'starter_score' | 'bench_score' | 'average_age';

export const RANK_BOARD_CONFIG: Record<RankBoardKey, { title: string; note: string; scoreLabel: string; rankField: RankField; tiedField: TiedField; scoreField: ScoreField }> = {
  franchise: {
    title: 'Franchise Value',
    note: 'Total roster value plus owned draft capital. The long-term asset base.',
    scoreLabel: 'Roster Value + Draft Capital',
    rankField: 'franchise_rank',
    tiedField: 'franchise_rank_tied',
    scoreField: 'franchise_score',
  },
  draft_capital: {
    title: 'Draft Capital',
    note: 'Who controls upcoming picks. Open Draft Center for pick-by-pick ownership.',
    scoreLabel: 'Draft Capital Score',
    rankField: 'draft_capital_rank',
    tiedField: 'draft_capital_rank_tied',
    scoreField: 'draft_capital_score',
  },
  starter: {
    title: 'Starter Quality',
    note: "Combined strength of each team's starting lineup only. Bench excluded.",
    scoreLabel: 'Starter Score',
    rankField: 'starter_rank',
    tiedField: 'starter_rank_tied',
    scoreField: 'starter_score',
  },
  bench: {
    title: 'Bench Depth',
    note: "Depth and value of each team's bench. Usable reinforcements if a starter goes down.",
    scoreLabel: 'Bench Score',
    rankField: 'bench_rank',
    tiedField: 'bench_rank_tied',
    scoreField: 'bench_score',
  },
  age: {
    title: 'Roster Age',
    note: "Average age of each team's starters. #1 is the youngest roster, the longest window.",
    scoreLabel: 'Avg Starter Age',
    rankField: 'age_rank',
    tiedField: 'age_rank_tied',
    scoreField: 'average_age',
  },
};

function rankLabel(value: number | null | undefined, tied = false): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return 'N/A';
  return `${tied ? 'T' : '#'}${Math.round(value)}`;
}

/** The board's headline number: ages keep one decimal, scores are whole numbers with separators. */
export function boardScoreText(board: RankBoardKey, value: number | null | undefined): string {
  if (board === 'age') return value == null || !Number.isFinite(value) ? '-' : value.toFixed(1);
  if (value == null || !Number.isFinite(value)) return 'N/A';
  return Math.round(value).toLocaleString('en-US');
}

/** Teams in the board's rank order, ties broken by score (best first); an unranked team sinks to the end. */
export function sortByBoard<T extends RankBoardTeam>(teams: readonly T[], board: RankBoardKey): T[] {
  const cfg = RANK_BOARD_CONFIG[board];
  return [...teams].sort((a, b) => {
    const ra = a[cfg.rankField] ?? Number.MAX_SAFE_INTEGER;
    const rb = b[cfg.rankField] ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return (b[cfg.scoreField] ?? 0) - (a[cfg.scoreField] ?? 0);
  });
}

/** The other ranks a row shows as context (never the board's own rank). */
export function boardSecondaryParts(board: RankBoardKey, team: RankBoardTeam): string[] {
  const power = rankLabel(team.power_rank, team.power_rank_tied);
  const franchise = rankLabel(team.franchise_rank, team.franchise_rank_tied);
  const draft = rankLabel(team.draft_capital_rank, team.draft_capital_rank_tied);
  const starter = rankLabel(team.starter_rank, team.starter_rank_tied);
  const bench = rankLabel(team.bench_rank, team.bench_rank_tied);
  if (board === 'franchise') return [`Roster Power ${power}`, `Draft ${draft}`, `Starter ${starter}`];
  if (board === 'draft_capital') {
    const firsts = team.first_rounders ?? 0;
    return [`Roster Power ${power}`, `Franchise ${franchise}`, firsts ? `${firsts} firsts` : `Picks ${team.pick_count ?? 0}`];
  }
  if (board === 'age') return [`Roster Power ${power}`, `Franchise ${franchise}`, `Starter ${starter}`];
  return [`Roster Power ${power}`, `Franchise ${franchise}`, `Starter ${starter}`, `Bench ${bench}`, `Draft ${draft}`];
}

/** The rows a board shows: all of them when expanded or short, else the top three plus your own team when it sits below. */
export function visibleBoardTeams<T extends RankBoardTeam>(ordered: readonly T[], expanded: boolean, myRosterId: string): T[] {
  if (expanded || ordered.length <= BOARD_PREVIEW_COUNT + 1) return [...ordered];
  return ordered.filter((team, index) => index < BOARD_PREVIEW_COUNT || team.roster_id === myRosterId);
}

export function canCollapseBoard(total: number): boolean {
  return total > BOARD_PREVIEW_COUNT + 1;
}

export function boardToggleLabel(total: number, expanded: boolean): string {
  return expanded ? 'Show top 3' : `Show all ${total} teams`;
}

export interface BoardSummaryPart {
  key: string;
  text: string;
  strong?: boolean;
  tone?: 'accent';
}

/** The collapsed summary: the leader and the score, then where you sit when you are not the leader. */
export function boardSummaryParts(board: RankBoardKey, ordered: readonly RankBoardTeam[], myRosterId: string): BoardSummaryPart[] {
  const cfg = RANK_BOARD_CONFIG[board];
  const leader = ordered[0];
  if (!leader) return [];
  const mine = ordered.find((team) => team.roster_id === myRosterId);
  const iLead = Boolean(mine && leader.roster_id === mine.roster_id);
  const parts: BoardSummaryPart[] = [
    { key: 'leader', text: `${iLead ? 'You lead' : `1. ${leader.team_name || 'Team'}`} · ${boardScoreText(board, leader[cfg.scoreField])}`, strong: true },
  ];
  if (mine && !iLead) parts.push({ key: 'you', text: `You ${boardScoreText(board, mine[cfg.scoreField])}`, tone: 'accent' });
  return parts;
}
