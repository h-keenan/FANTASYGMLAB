import { shortPlayerName } from './playerNameDisplay.ts';
import type { GameKeyPlayer, GameKeyPlayers } from './deskTypes.ts';

/** What the Key players section shows. Pure, so the wording and the states are tested without a screen. */
export type KeyPlayersPlan =
  | { kind: 'hidden' }
  | { kind: 'loading' }
  | { kind: 'failed'; title: string; text: string }
  | { kind: 'note'; title: string; text: string }
  | { kind: 'list'; title: string; caption: string | null; rows: KeyPlayerRow[]; refreshFailed: boolean };

export interface KeyPlayerRow {
  id: string;
  name: string;
  sub: string;
  statLine: string;
  points: string | null;
  yours: boolean;
  player: { id: string; name: string; team: string | null; position: string | null };
  label: string;
}

export const KEY_PLAYERS_TITLE = 'Key players';
export const WATCH_TITLE = 'Players to watch';

const LIVE = new Set(['live', 'halftime', 'delayed']);

export function formatPoints(points: number | null | undefined): string | null {
  if (typeof points !== 'number' || !Number.isFinite(points)) return null;
  return points.toFixed(1);
}

export function keyPlayerRow(p: GameKeyPlayer, yoursIds: ReadonlySet<string>, yourLeagues?: ReadonlyMap<string, readonly string[]>): KeyPlayerRow {
  // One of yours carries its league names after the stats, so the game page lists him once (the "Your players" part leaves him out).
  const sub = [p.position, p.team].filter(Boolean).join(', ');
  const points = formatPoints(p.points);
  const name = p.position === 'DEF' ? p.name : shortPlayerName(p.name);
  const yours = yoursIds.has(p.player_id);
  const statLine = [p.stat_line, ...(yours ? (yourLeagues?.get(p.player_id) ?? []) : [])].filter(Boolean).join(', ');
  return {
    id: p.player_id,
    name,
    sub,
    statLine,
    points,
    yours,
    player: { id: p.player_id, name: p.name, team: p.team ?? null, position: p.position ?? null },
    label: [p.name, sub, statLine, points ? `${points} points` : '', yours ? 'one of your players' : ''].filter(Boolean).join(', '),
  };
}

/** The status code of a failed read, when it has one. */
export function errorStatus(error: unknown): number | null {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' ? status : null;
}

/**
 * One decision for the section. An older server (404) hides it quietly. Numbers are never shown as live unless the server
 * said the game is live or final and sent real lines; a refresh that failed keeps the last good list under a "try again" strip.
 */
export function keyPlayersPlan(input: {
  data: GameKeyPlayers | undefined;
  pending: boolean;
  error: unknown;
  yoursIds: ReadonlySet<string>;
  /** League names per player of yours (added to his row's line). */
  yourLeagues?: ReadonlyMap<string, readonly string[]>;
}): KeyPlayersPlan {
  const { data, pending, error, yoursIds, yourLeagues } = input;
  if (data === undefined) {
    if (pending) return { kind: 'loading' };
    if (errorStatus(error) === 404) return { kind: 'hidden' };
    if (error) return { kind: 'failed', title: KEY_PLAYERS_TITLE, text: "The key players for this game didn't load." };
    return { kind: 'hidden' };
  }
  const refreshFailed = Boolean(error) && errorStatus(error) !== 404;
  const live = LIVE.has(data.state ?? '');
  const final = data.state === 'final';
  if (data.mode === 'watch' && data.players.length) {
    return { kind: 'list', title: WATCH_TITLE, caption: 'Well-known players on each team. Stats show once the game starts.', rows: data.players.map((p) => keyPlayerRow(p, yoursIds, yourLeagues)), refreshFailed };
  }
  if (data.mode === 'performers' && data.players.length && (live || final)) {
    return { kind: 'list', title: KEY_PLAYERS_TITLE, caption: final ? 'Final numbers for this game, both teams.' : 'Best of both teams so far, by fantasy points. Updates as the game moves.', rows: data.players.map((p) => keyPlayerRow(p, yoursIds, yourLeagues)), refreshFailed };
  }
  if (data.reason === 'stats_unavailable') {
    return { kind: 'note', title: KEY_PLAYERS_TITLE, text: live ? 'Live stats are not available right now. We will show them as soon as they are.' : 'Stats for this game are not available.' };
  }
  if (data.reason === 'nobody_yet') {
    return { kind: 'note', title: KEY_PLAYERS_TITLE, text: 'Nobody has put up numbers yet.' };
  }
  return { kind: 'hidden' };
}

/** How often to ask again: only while the game is on, at the server's own pace (never faster than every 15 seconds). */
export function keyPlayersPollMs(data: GameKeyPlayers | undefined): number | false {
  if (!data || !LIVE.has(data.state ?? '')) return false;
  const hint = typeof data.poll_hint_seconds === 'number' && data.poll_hint_seconds > 0 ? data.poll_hint_seconds : 30;
  return Math.max(15, hint) * 1000;
}

/** Your players in this game that the key-players list does not already show (a player sits in one list, marked "Yours" where he is a key player). */
export function startersBesideKey<T extends { player_id: string }>(starters: readonly T[], plan: KeyPlayersPlan): T[] {
  if (plan.kind !== 'list') return [...starters];
  const shown = new Set(plan.rows.map((r) => r.id));
  return starters.filter((s) => !shown.has(s.player_id));
}

/** League names per player id, from the feed's starters. */
export function startersLeagues(starters: ReadonlyArray<{ player_id: string; leagues?: ReadonlyArray<{ league_name: string }> }>): Map<string, string[]> {
  return new Map(starters.map((s) => [s.player_id, (s.leagues ?? []).map((l) => l.league_name)] as [string, string[]]));
}
