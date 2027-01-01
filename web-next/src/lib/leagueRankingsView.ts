/**
 * League Rankings screen copy and view logic, one definition for web and app (byte-identical lib twin, registered in
 * scripts/check_lib_twins.mjs). The screen is one hero ("Your standing": one line per rank (standings, roster power) with a thin
 * position bar, plus four rank bars), a Standings / Roster power switch, and a "Top 3 and you" list with a "See all N teams" row that expands in place.
 * Colour rule: a strong rank (top third) is green, everything else is a muted neutral; nothing here is ever red.
 * Sentence case, middle dots, never an em-dash. Every figure is already computed server-side (team-rankings); this only
 * orders and words it, and a missing figure is left out, never invented.
 */

export const RANKINGS_COPY = {
  title: "Rankings",
  standings: "Standings",
  power: "This season",
  yourStanding: "Your standing",
  topAndYou: "Top 3 and you",
  record: "record",
  powerScoreLabel: "power",
  you: "You",
  showFewer: "Show fewer",
  rosterPower: "Roster Power",
  seatPower: "roster strength",
  unavailable: "Rankings are not available yet",
} as const;

export type RankingsView = "standings" | "power";

/** How many teams the list shows before the "See all" row. */
export const RANKINGS_SHOWN = 3;

export interface RankingsTeamLike {
  roster_id: string;
  team_name: string | null;
  owner_name: string | null;
  avatar_url?: string | null;
  record_label?: string | null;
  points_for_label?: string | null;
  standing_rank?: number | null;
  power_rank: number | null;
  power_rank_tied: boolean;
  power_score?: number | null;
  franchise_rank: number | null;
  franchise_rank_tied: boolean;
  draft_capital_rank: number | null;
  draft_capital_rank_tied: boolean;
  starter_rank: number | null;
  starter_rank_tied: boolean;
  bench_rank: number | null;
  bench_rank_tied: boolean;
}

/** "#4", or "T4" for a shared rank. */
export function rankText(rank: number | null | undefined, tied = false): string {
  if (rank == null || !Number.isFinite(rank) || rank <= 0) return "N/A";
  return `${tied ? "T" : "#"}${Math.round(rank)}`;
}

/** Best team 1, worst 0; null when it cannot be told. */
export function rankFraction(rank: number | null | undefined, total: number): number | null {
  if (rank == null || rank <= 0 || total <= 1) return null;
  return Math.max(0, Math.min(1, (total - rank) / (total - 1)));
}

/** Top third reads green; the rest is a muted neutral. Never red. */
export function rankTone(rank: number | null | undefined, total: number): "positive" | "neutral" {
  const f = rankFraction(rank, total);
  return f != null && f >= 0.67 ? "positive" : "neutral";
}

export type SeatState = "playoff" | "out" | "you";
export interface SeatChip {
  n: number;
  state: SeatState;
}

/** One chip per seat 1..total: playoff seats tinted, the viewer's own seat lit. */
export function seatChips(total: number, rank: number | null | undefined, playoffTeams: number | null | undefined): SeatChip[] {
  const line = playoffTeams != null && playoffTeams > 0 ? playoffTeams : Math.floor(total / 2);
  return Array.from({ length: Math.max(0, total) }, (_, i) => {
    const n = i + 1;
    return { n, state: rank === n ? ("you" as const) : n <= line ? ("playoff" as const) : ("out" as const) };
  });
}

export interface RankBarView {
  key: "franchise" | "draft_capital" | "starter" | "bench";
  label: string;
  rankText: string;
  /** 0..1 width of the bar. */
  fill: number;
  tone: "positive" | "neutral";
}

/** One "where you sit" line of the hero: label, "#2 of 8", a thin bar with the position, and a quiet note. `chips` is the per-seat data behind it. */
export interface SeatLineView {
  label: string;
  note: string;
  /** "#2 of 8", "T2 of 8" for a shared rank, "N/A" when unranked. */
  rankText: string;
  /** 0..1 width of the bar: the best seat fills it, the last seat leaves a sliver (same scale as the four rank bars). */
  fill: number;
  tone: "positive" | "neutral";
  chips: SeatChip[];
}

function seatLine(label: string, note: string, rank: number | null | undefined, tied: boolean, total: number, playoffTeams: number | null | undefined): SeatLineView {
  return {
    label,
    note,
    rankText: rank == null || !Number.isFinite(rank) || rank <= 0 ? "N/A" : `${rankText(rank, tied)} of ${total}`,
    fill: rank == null || rank <= 0 || total <= 0 ? 0 : Math.max(0.08, Math.min(1, (total - rank + 1) / total)),
    tone: rankTone(rank, total),
    chips: seatChips(total, rank, playoffTeams),
  };
}

export interface RankingsHeroView {
  kicker: string;
  title: string;
  subtitle: string;
  standingsSeat: SeatLineView | null;
  powerSeat: SeatLineView;
  playoffLine: string | null;
  bars: RankBarView[];
}

/** The "Your standing" hero. `weekLabel` is the server's ("Through Week 14"); lower-cased after the first word for the quiet note. */
export function rankingsHeroView(me: RankingsTeamLike, total: number, opts: { playoffTeams?: number | null; weekLabel?: string | null; standingsAvailable?: boolean }): RankingsHeroView {
  const standingsOn = opts.standingsAvailable !== false && me.standing_rank != null;
  const record = me.record_label ? `Record ${me.record_label}` : "Record not available";
  const standingPart = me.standing_rank != null ? ` · Standings ${rankText(me.standing_rank)}` : "";
  const week = opts.weekLabel ? opts.weekLabel.charAt(0).toLowerCase() + opts.weekLabel.slice(1) : "this season";
  const bar = (key: RankBarView["key"], label: string, rank: number | null, tied: boolean): RankBarView => {
    const f = rankFraction(rank, total);
    return { key, label, rankText: rankText(rank, tied), fill: f == null || rank == null ? 0 : Math.max(0.08, (total - rank + 1) / Math.max(1, total)), tone: rankTone(rank, total) };
  };
  return {
    kicker: RANKINGS_COPY.yourStanding,
    title: `${RANKINGS_COPY.rosterPower} ${rankText(me.power_rank, me.power_rank_tied)} of ${total}`,
    subtitle: `${record}${standingPart}`,
    standingsSeat: standingsOn ? seatLine(RANKINGS_COPY.standings, week, me.standing_rank, false, total, opts.playoffTeams) : null,
    powerSeat: seatLine(RANKINGS_COPY.rosterPower, RANKINGS_COPY.seatPower, me.power_rank, me.power_rank_tied, total, opts.playoffTeams),
    playoffLine: opts.playoffTeams != null && opts.playoffTeams > 0 && opts.playoffTeams < total ? `Playoff line after #${opts.playoffTeams}` : null,
    bars: [
      bar("franchise", "Long term", me.franchise_rank, me.franchise_rank_tied),
      bar("draft_capital", "Draft capital", me.draft_capital_rank, me.draft_capital_rank_tied),
      bar("starter", "Starters", me.starter_rank, me.starter_rank_tied),
      bar("bench", "Bench", me.bench_rank, me.bench_rank_tied),
    ],
  };
}

/** Teams in the order of the chosen view; an unranked team sinks to the end. */
export function orderTeams<T extends RankingsTeamLike>(teams: readonly T[], view: RankingsView): T[] {
  const key = (t: T) => (view === "standings" ? t.standing_rank : t.power_rank) ?? Number.MAX_SAFE_INTEGER;
  return [...teams].sort((a, b) => key(a) - key(b));
}

export interface RankingsRowView {
  rosterId: string;
  rankText: string;
  name: string;
  sub: string;
  metric: string;
  metricLabel: string;
  /** Top three and a strong record read green; the rest is neutral. */
  tone: "positive" | "neutral";
  mine: boolean;
}

function wholeNumber(value: number | null | undefined): string {
  return value == null || !Number.isFinite(value) ? "N/A" : Math.round(value).toLocaleString("en-US");
}

export function rankingsRowView(team: RankingsTeamLike, view: RankingsView, total: number, myRosterId: string): RankingsRowView {
  const owner = team.owner_name || "Manager";
  const standings = view === "standings";
  const rank = standings ? team.standing_rank : team.power_rank;
  const sub = standings
    ? [owner, team.points_for_label ? `PF ${team.points_for_label}` : null].filter(Boolean).join(" · ")
    : [owner, team.record_label].filter(Boolean).join(" · ");
  return {
    rosterId: team.roster_id,
    rankText: rankText(rank, standings ? false : team.power_rank_tied),
    name: team.team_name || "Team",
    sub,
    metric: standings ? team.record_label || "N/A" : wholeNumber(team.power_score),
    metricLabel: standings ? RANKINGS_COPY.record : RANKINGS_COPY.powerScoreLabel,
    tone: rankTone(rank, total),
    mine: Boolean(myRosterId) && team.roster_id === myRosterId,
  };
}

export interface TopAndYou<T> {
  /** The leaders, always shown. */
  head: T[];
  /** The viewer's own row when it sits below the leaders (shown under a gap while the list is closed). */
  pinned: T | null;
  /** Everything after the leaders, in order (revealed by "See all"). */
  rest: T[];
}

export function topAndYou<T extends { roster_id: string }>(ordered: readonly T[], myRosterId: string, shown: number = RANKINGS_SHOWN): TopAndYou<T> {
  const head = ordered.slice(0, shown);
  const rest = ordered.slice(shown);
  const mine = myRosterId ? rest.find((t) => t.roster_id === myRosterId) ?? null : null;
  return { head, pinned: mine, rest };
}

/** Whether the closed list needs a "..." between the leaders and the pinned row (they are not neighbours). */
export function hasGap<T extends { roster_id: string }>(ordered: readonly T[], pinned: T | null, shown: number = RANKINGS_SHOWN): boolean {
  return pinned != null && ordered.indexOf(pinned) > shown;
}

export function seeAllTeamsLabel(total: number, open: boolean): string {
  return open ? RANKINGS_COPY.showFewer : `See all ${total} teams`;
}

export function moreTeamsLabel(total: number, shown: number = RANKINGS_SHOWN): string {
  return `${Math.max(0, total - shown)} more`;
}

export function teamsCountLabel(total: number): string {
  return `${total} teams`;
}
