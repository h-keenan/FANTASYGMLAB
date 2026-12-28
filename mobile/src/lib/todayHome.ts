/**
 * The new Today ("home") view models. App only: the website has its own Today. Pure TS, no react-native, so it runs under node:test.
 *
 * Honesty rule (production can run an older server than the app): every number here is read from a field the server really sent.
 * A gauge whose number is missing is left out (never a zero, never "coming soon"), and a section with nothing real to show is null.
 *   - Move gauges: overall rating, this week's projection, value score and tier come from the matchup and waivers reads Today
 *     already makes; the lineup swap's gain is the server's own.
 *   - Lineup meters: points so far vs the projection, both from the matchup read.
 *   - Team strength rings: the needs model's slot ranks (older servers have no needs_model: the section is hidden).
 *   - Long-term outlook: draft capital and roster age ranks from the league's team rankings.
 *   - NFL scores: this week's games from /v1/desk/live where the server has it, else the games of the players in your matchup.
 */
import { TEAM_COLORS } from './teamColors.ts';
import { todayLineupRows, kickoffLabel, type DayGame, type DayLineupRow, type DayMatchupInput } from './todayDay.ts';
import { shortPlayerName } from './playerNameDisplay.ts';
import { tierTextLabel } from './playerTier.ts';
import { leagueView, type DeskGameView, type DeskLeagueView } from './deskView.ts';
import type { DeskGlance } from './deskTypes.ts';

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const one = (n: number): string => n.toFixed(1);

// ---------------------------------------------------------------------------------------------------------------------
// Moves
// ---------------------------------------------------------------------------------------------------------------------

export interface PlayerFacts {
  ovr: number | null;
  /** This week's projection, one decimal; null when the server sent none. */
  proj: number | null;
  tier: string | null;
  /** The season-long value score (waiver rows). */
  value: number | null;
}

export interface FactsSource {
  player_id?: string | null;
  overall_rating?: number | null;
  tier?: string | null;
  score?: number | null;
  projection?: { point_estimate: number | null } | null;
}

/** Everything the matchup and waivers reads say about a player, by id. Later sources do not overwrite a number an earlier one had. */
export function playerFactsById(sources: ReadonlyArray<ReadonlyArray<FactsSource> | null | undefined>): Map<string, PlayerFacts> {
  const out = new Map<string, PlayerFacts>();
  for (const list of sources) {
    for (const p of list ?? []) {
      const id = p.player_id;
      if (!id) continue;
      const prev = out.get(id) ?? { ovr: null, proj: null, tier: null, value: null };
      out.set(id, {
        ovr: prev.ovr ?? (finite(p.overall_rating) ? p.overall_rating : null),
        proj: prev.proj ?? (finite(p.projection?.point_estimate) ? (p.projection?.point_estimate as number) : null),
        tier: prev.tier ?? (p.tier || null),
        value: prev.value ?? (finite(p.score) ? p.score : null),
      });
    }
  }
  return out;
}

export interface MoveGaugeView {
  key: string;
  /** "P. Nacua"; null for a single-player card (the card title names him). */
  name: string | null;
  ovr: number | null;
  proj: string | null;
  value: string | null;
  tier: string | null;
}

/** A gauge is worth drawing only when at least one of its numbers is real. */
export function hasAnyGauge(g: Pick<MoveGaugeView, 'ovr' | 'proj' | 'value' | 'tier'>): boolean {
  return g.ovr != null || g.proj != null || g.value != null || g.tier != null;
}

export interface MoveGaugeInput {
  key: string;
  id: string | null;
  name: string | null;
  /** The tier the decision itself carried (used when the reads have none). */
  tier?: string | null;
}

/** One gauge per player named, in order, dropped when the server sent nothing for him. */
export function moveGauges(players: ReadonlyArray<MoveGaugeInput>, facts: ReadonlyMap<string, PlayerFacts>, opts: { named: boolean; withValue: boolean }): MoveGaugeView[] {
  const out: MoveGaugeView[] = [];
  for (const p of players) {
    const f = p.id ? facts.get(p.id) : undefined;
    const view: MoveGaugeView = {
      key: p.key,
      name: opts.named && p.name ? shortPlayerName(p.name) : null,
      ovr: f?.ovr ?? null,
      proj: f?.proj != null ? one(f.proj) : null,
      value: opts.withValue && f?.value != null ? String(Math.round(f.value)) : null,
      // Only a real tier name counts (a role label such as "Starter role" has no gems to draw).
      tier: [f?.tier, p.tier].find((t) => tierTextLabel(t) != null) ?? null,
    };
    if (hasAnyGauge(view)) out.push(view);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Lineup
// ---------------------------------------------------------------------------------------------------------------------

export interface LineupMeterRow extends DayLineupRow {
  /** Points scored so far (his game started); null before. */
  points: number | null;
  /** This week's projection; null when the server sent none. */
  proj: number | null;
  /** 0 to 1 of the projection reached (points, or 0 before kickoff); null with no projection: then no meter is drawn. */
  fill: number | null;
  /** Reached the projection: green; behind it: amber. Null with no meter. */
  onPace: boolean | null;
}

interface MeterPlayer {
  name: string | null;
  game_started?: boolean | null;
  game_status?: 'scheduled' | 'in_progress' | 'final' | null;
  actual_points?: number | null;
  projection?: { point_estimate: number | null } | null;
}
interface MeterSide {
  has_live_data?: boolean;
  starters: ReadonlyArray<MeterPlayer>;
  real_starters?: ReadonlyArray<MeterPlayer>;
}

/** Your lineup rows (lib/todayDay.ts) with the numbers behind each right-hand figure, for the points-vs-projection meter. */
export function lineupMeterRows(matchup: (DayMatchupInput & { my_team: (DayMatchupInput['my_team'] & MeterSide) | null }) | null | undefined): LineupMeterRow[] {
  const rows = todayLineupRows(matchup);
  const side = matchup?.my_team as MeterSide | null | undefined;
  const players = side ? (side.has_live_data && side.real_starters && side.real_starters.length > 0 ? side.real_starters : side.starters).filter((p) => Boolean(p.name)) : [];
  return rows.map((r, i) => {
    const p = players[i];
    const started = p?.game_started === true || p?.game_status === 'in_progress' || p?.game_status === 'final';
    const points = started && finite(p?.actual_points) ? (p?.actual_points as number) : null;
    const proj = finite(p?.projection?.point_estimate) && (p?.projection?.point_estimate as number) > 0 ? (p?.projection?.point_estimate as number) : null;
    const fill = proj != null ? Math.max(0, Math.min(1, (points ?? 0) / proj)) : null;
    return { ...r, points, proj, fill, onPace: proj != null && points != null ? points >= proj : null };
  });
}

/** "proj 15.2" under a live score; null when the server sent no projection or the figure on the right already is the projection. */
export function projectionCaption(r: Pick<LineupMeterRow, 'proj' | 'valueKind'>): string | null {
  if (r.proj == null) return null;
  return r.valueKind === 'points' ? `proj ${one(r.proj)}` : 'projected';
}

// ---------------------------------------------------------------------------------------------------------------------
// NFL scores
// ---------------------------------------------------------------------------------------------------------------------

/** The games of the players in your matchup (lib/todayDay.ts todayGames) as the shared game strip's cards. */
export function dayGamesToViews(games: ReadonlyArray<DayGame>): DeskGameView[] {
  return games
    .filter((g) => !g.fictional)
    .map((g) => {
      const live = g.state === 'live';
      const final = g.state === 'final';
      const status = g.status ?? (final ? 'Final' : live ? 'Live' : 'Upcoming');
      const hasScore = g.away.score != null && g.home.score != null && g.state !== 'upcoming';
      return {
        id: g.key,
        away: g.away.code,
        home: g.home.code,
        awayScore: hasScore ? String(g.away.score) : null,
        homeScore: hasScore ? String(g.home.score) : null,
        status,
        live,
        final,
        yourPlayers: 1,
        awayColor: TEAM_COLORS[g.away.code] ?? null,
        homeColor: TEAM_COLORS[g.home.code] ?? null,
        label: `${g.away.code} at ${g.home.code}, ${status}${hasScore ? `, ${g.away.score} to ${g.home.score}` : ''}`,
        game: { game_id: g.key, home: g.home.code, away: g.away.code },
      } as DeskGameView;
    });
}

export { kickoffLabel };

// ---------------------------------------------------------------------------------------------------------------------
// Team strength and long-term outlook
// ---------------------------------------------------------------------------------------------------------------------

export interface StrengthRing {
  position: string;
  /** 1 = best of `of`. The average of the room's starter slot ranks (WR1, WR2, WR3), rounded. */
  rank: number;
  of: number;
  /** 0 to 100, best = 100. */
  fill: number;
}

export interface NeedsModelInput {
  positions?: ReadonlyArray<{ position: string; slot_ranks?: ReadonlyArray<{ rank: number; of: number }> | null }> | null;
}

const ROOMS = ['QB', 'RB', 'WR', 'TE'];

/** QB / RB / WR / TE rings from the needs model's slot ranks. A room the model did not rank is left out; none ranked means no section. */
export function strengthRings(model: NeedsModelInput | null | undefined): StrengthRing[] {
  const out: StrengthRing[] = [];
  for (const position of ROOMS) {
    const row = (model?.positions ?? []).find((p) => p.position === position);
    const slots = (row?.slot_ranks ?? []).filter((s) => finite(s.rank) && finite(s.of) && s.of >= 2 && s.rank >= 1 && s.rank <= s.of);
    if (!slots.length) continue;
    const of = slots[0].of;
    const rank = Math.max(1, Math.min(of, Math.round(slots.reduce((sum, s) => sum + s.rank, 0) / slots.length)));
    out.push({ position, rank, of, fill: Math.round(((of - rank) / (of - 1)) * 100) });
  }
  return out;
}

export interface OutlookRow {
  key: 'capital' | 'age';
  label: string;
  rank: number;
  of: number;
  fill: number;
}

export interface RankingRowInput {
  roster_id?: string | number | null;
  draft_capital_rank?: number | null;
  age_rank?: number | null;
}

/** Draft capital and roster age ranks for your team, with a bar each. Rows the server did not rank are left out. */
export function outlookRows(rankings: ReadonlyArray<RankingRowInput> | null | undefined, myRosterId: string | number | null | undefined): OutlookRow[] {
  const size = rankings?.length ?? 0;
  if (size < 2 || myRosterId == null) return [];
  const mine = rankings!.find((r) => String(r.roster_id) === String(myRosterId));
  if (!mine) return [];
  const out: OutlookRow[] = [];
  const add = (key: OutlookRow['key'], label: string, rank: number | null | undefined) => {
    if (!finite(rank) || rank < 1 || rank > size) return;
    out.push({ key, label, rank, of: size, fill: Math.round(((size - rank) / (size - 1)) * 100) });
  };
  add('capital', 'Draft capital', mine.draft_capital_rank);
  add('age', 'Roster age', mine.age_rank);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Your other leagues
// ---------------------------------------------------------------------------------------------------------------------

export interface OtherLeagueRow extends DeskLeagueView {
  /** "Winning" / "Behind" once a score is in; null before. */
  state: 'winning' | 'behind' | null;
}

/** The glance's other leagues as rows (record and standing; the score line and who is ahead only when the server sent a matchup). */
export function otherLeagueRows(glance: DeskGlance | null | undefined, currentLeagueId: string, now: number): OtherLeagueRow[] {
  return (glance?.leagues ?? [])
    .filter((l) => l.league_id !== currentLeagueId)
    .map((l) => {
      const view = leagueView(l, now);
      const r = l.matchup?.result;
      const state = view.mine != null && (r === 'winning' || r === 'losing') ? (r === 'winning' ? 'winning' : 'behind') : null;
      return { ...view, state };
    });
}
