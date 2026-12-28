/**
 * Home screen widget snapshot (pure; no React Native imports so node:test can run it).
 *
 * The app writes ONE small JSON document when it refreshes or goes to the background; the widgets only read it. The
 * widget never holds a login and never calls the server. Orchestration, flag and native bridge: homeWidgets.ts.
 *
 * Only what a widget shows is stored: league and team names, scores, win chance, a move sentence and its deadline,
 * alert titles, times. No email, no token, no player or league ids (taps carry a league fingerprint, see
 * homeWidgetLinks.ts). Free and Pro move rules are the server's: it already sends Free accounts lineup moves only,
 * so this file adds no gate of its own. The word "live" never appears in any text here (a snapshot is not a scoreboard).
 */
import { buildWidgetLink, type WidgetMovePage } from './homeWidgetLinks.ts';

export const HOME_WIDGET_SCHEMA = 1;

/** Same switch syntax as the Live Activities flag; separate variable, OFF unless set at build time. */
export function parseHomeWidgetsFlag(raw: string | undefined | null): boolean {
  const v = (raw ?? '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'on';
}
/** Older than this on a game day, the widgets dim the scores and say they may be behind (founders to confirm). */
export const STALE_GAME_DAY_MS = 2 * 60 * 60 * 1000;
export const STALE_OTHER_MS = 12 * 60 * 60 * 1000;

export type PartState = 'ok' | 'no_game' | 'all_clear' | 'no_leagues' | 'coming_soon' | 'not_ready';

export interface MatchupPart {
  state: PartState;
  /** When this part was last built from the server (ms). Each part is dated on its own. */
  at: number;
  leagueName?: string;
  week?: number;
  myName?: string;
  myShort?: string;
  myRecord?: string;
  myScore?: string;
  oppName?: string;
  oppShort?: string;
  oppRecord?: string;
  oppScore?: string;
  /** 0..100, present only when the server gave a win chance. */
  winPct?: number;
  /** "Leading by 8.7", "Trailing by 8.7" or "Tied". */
  marginLine?: string;
  link: string;
}

export interface MovePart {
  state: PartState;
  at: number;
  /** "Lineup", "Waiver" or "Trade". */
  kindLabel?: string;
  leagueName?: string;
  headline?: string;
  reason?: string;
  initials?: string[];
  /** "Sun 1:00 PM" and the instant it means (ms); the widget hides it once it has passed. */
  deadlineText?: string;
  deadlineAt?: number;
  link: string;
}

export interface AlertRow {
  title: string;
  /** "out" is the only red one; "questionable" is amber; null is a plain blue dot. */
  injury: 'out' | 'questionable' | null;
}

export interface AlertsPart {
  state: PartState;
  at: number;
  leagueName?: string;
  newCount?: number;
  items?: AlertRow[];
  link: string;
}

export interface HomeWidgetSnapshot {
  v: typeof HOME_WIDGET_SCHEMA;
  signedIn: boolean;
  /** When the app wrote this (ms). */
  updatedAt: number;
  /** Stale limit chosen at write time (ms). */
  staleAfterMs: number;
  matchup?: MatchupPart;
  move?: MovePart;
  alerts?: AlertsPart;
}

// ---- inputs (structural subsets of the API types, so this file imports nothing from the app) ----

export type Fetched<T> =
  | { status: 'ok'; data: T }
  /** The server answered 404: it does not have this route yet. */
  | { status: 'missing' }
  | { status: 'failed' };

interface TeamInput {
  team_name: string;
  wins: number | null;
  losses: number | null;
  ties: number | null;
}

export interface MatchupInput {
  week: number | null;
  game_state?: 'pregame' | 'live' | 'between_games' | 'final' | null;
  my_team: TeamInput | null;
  opponent: TeamInput | null;
  real_comparison: { my_points: number; opponent_points: number } | null;
  win_probability?: { available: boolean; probability?: number } | null;
}

interface MoveInput {
  league_id: string;
  league_name: string;
  kind: string;
  headline: string;
  reason?: string;
  players?: { name: string }[];
  deadline?: { at: string } | null;
  route?: string;
  done?: boolean;
}

export interface MovesInput {
  state?: string;
  moves?: MoveInput[];
  locked_kinds?: string[];
}

export interface AlertsInput {
  items: { title: string | null; read: boolean; event_type?: string | null }[];
}

export interface OwnLeagueInput {
  league_id: string;
  league_name: string;
}

export interface BuildInput {
  now: number;
  signedIn: boolean;
  /** The user's saved leagues. Must be known: when they could not be loaded the caller writes nothing. */
  leagues: OwnLeagueInput[];
  /** Most recently opened league id, if any. */
  lastLeagueId: string | null;
  /** Matchup and alerts for the league chosen by pickLeague. */
  matchup: Fetched<MatchupInput>;
  moves: Fetched<MovesInput>;
  alerts: Fetched<AlertsInput>;
  /** The snapshot currently on the phone; a failed fetch keeps its old part (with its old time). */
  previous: HomeWidgetSnapshot | null;
}

/**
 * Which league the Matchup and Alerts widgets use: the league you opened most recently, if it is still one of your
 * saved leagues; otherwise your first saved league. Null when you have none.
 */
export function pickLeague(leagues: OwnLeagueInput[], lastLeagueId: string | null): OwnLeagueInput | null {
  if (!leagues.length) return null;
  return leagues.find((l) => l.league_id === lastLeagueId) ?? leagues[0];
}

export function signedOutSnapshot(now: number): HomeWidgetSnapshot {
  return { v: HOME_WIDGET_SCHEMA, signedIn: false, updatedAt: now, staleAfterMs: STALE_OTHER_MS };
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Sun 1:00 PM" in the phone's own time zone. */
export function formatDeadline(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${DAYS[d.getDay()]} ${h12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "River Rovers" -> "Rovers" (the small widget has no room for the whole name). */
export function shortTeamName(name: string): string {
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? '';
  return (last.length > 12 ? last.slice(0, 12) : last) || name.trim().slice(0, 12);
}

export function initialsOf(name: string): string {
  const parts = name.replace(/[^A-Za-z\s.'-]/g, '').split(/[\s.]+/).filter(Boolean);
  if (!parts.length) return '';
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

function record(t: { wins: number | null; losses: number | null; ties: number | null }): string | undefined {
  if (t.wins == null || t.losses == null) return undefined;
  return t.ties ? `${t.wins}-${t.losses}-${t.ties}` : `${t.wins}-${t.losses}`;
}

function score(n: number): string {
  return n.toFixed(1);
}

function clean(s: string | null | undefined, max: number): string {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}...` : t;
}

/** "Out" (and IR) is red; Questionable and Doubtful are amber; anything else is not an injury dot. */
export function injurySeverity(title: string, eventType?: string | null): 'out' | 'questionable' | null {
  const text = `${title} ${eventType ?? ''}`.toLowerCase();
  if (!/injur|\bout\b|\bir\b|questionable|doubtful|ruled out/.test(text)) return null;
  if (/questionable|doubtful/.test(text)) return 'questionable';
  if (/\bout\b|\bir\b|ruled out|injured reserve/.test(text)) return 'out';
  return null;
}

const GAME_DOW = new Set([0, 1, 4, 6]); // Sun, Mon, Thu, Sat

export function staleLimit(now: number, gameState: string | null | undefined): number {
  const live = gameState === 'live' || gameState === 'between_games' || gameState === 'pregame';
  return live || GAME_DOW.has(new Date(now).getDay()) ? STALE_GAME_DAY_MS : STALE_OTHER_MS;
}

function buildMatchup(
  now: number,
  league: OwnLeagueInput | null,
  f: Fetched<MatchupInput>,
  prev: MatchupPart | undefined,
): MatchupPart {
  const link = buildWidgetLink('matchup', { leagueId: league?.league_id });
  if (!league) return { state: 'no_leagues', at: now, link: buildWidgetLink('add-league') };
  if (f.status === 'missing') return { state: 'coming_soon', at: now, link: buildWidgetLink('open') };
  if (f.status === 'failed') return prev ?? { state: 'not_ready', at: now, link: buildWidgetLink('open') };
  const m = f.data;
  const base = { at: now, leagueName: clean(league.league_name, 40), ...(m.week != null ? { week: m.week } : {}), link };
  if (!m.my_team || !m.opponent || !m.real_comparison) return { state: 'no_game', ...base };
  const mine = m.real_comparison.my_points;
  const theirs = m.real_comparison.opponent_points;
  const gap = Math.round(Math.abs(mine - theirs) * 10) / 10;
  const diff = mine >= theirs ? gap : -gap;
  const wp = m.win_probability;
  const winPct =
    wp?.available === true && typeof wp.probability === 'number' && Number.isFinite(wp.probability)
      ? Math.max(0, Math.min(100, Math.round(wp.probability * 100)))
      : undefined;
  const out: MatchupPart = {
    state: 'ok',
    ...base,
    myName: clean(m.my_team.team_name, 30),
    myShort: shortTeamName(m.my_team.team_name),
    myScore: score(mine),
    oppName: clean(m.opponent.team_name, 30),
    oppShort: shortTeamName(m.opponent.team_name),
    oppScore: score(theirs),
    marginLine: diff === 0 ? 'Tied' : diff > 0 ? `Leading by ${score(diff)}` : `Trailing by ${score(-diff)}`,
  };
  const myRec = record(m.my_team);
  const oppRec = record(m.opponent);
  if (myRec) out.myRecord = myRec;
  if (oppRec) out.oppRecord = oppRec;
  if (winPct !== undefined) out.winPct = winPct;
  return out;
}

const KIND_LABEL: Record<string, string> = { lineup: 'Lineup', waiver: 'Waiver', trade: 'Trade' };
const PAGES: string[] = ['matchup', 'waivers', 'trade_hub'];
const KIND_PAGE: Record<string, WidgetMovePage> = { lineup: 'matchup', waiver: 'waivers', trade: 'trade_hub' };

function buildMove(
  now: number,
  leagues: OwnLeagueInput[],
  f: Fetched<MovesInput>,
  prev: MovePart | undefined,
): MovePart {
  if (!leagues.length) return { state: 'no_leagues', at: now, link: buildWidgetLink('add-league') };
  if (f.status === 'missing') return { state: 'coming_soon', at: now, link: buildWidgetLink('open') };
  if (f.status === 'failed') return prev ?? { state: 'not_ready', at: now, link: buildWidgetLink('open') };
  const d = f.data;
  if (d.state === 'unavailable') return prev ?? { state: 'not_ready', at: now, link: buildWidgetLink('open') };
  if (d.state === 'no_leagues') return { state: 'no_leagues', at: now, link: buildWidgetLink('add-league') };
  const own = new Set(leagues.map((l) => l.league_id));
  const locked = new Set(d.locked_kinds ?? []);
  const open = (d.moves ?? []).find(
    (x) => !x.done && !!KIND_LABEL[x.kind] && !locked.has(x.kind) && own.has(x.league_id) && clean(x.headline, 1) !== '',
  );
  if (!open) return { state: 'all_clear', at: now, link: buildWidgetLink('open') };
  const deadlineAt = open.deadline?.at ? Date.parse(open.deadline.at) : NaN;
  const reason = clean(open.reason, 140);
  const initials = (open.players ?? []).map((p) => initialsOf(p.name)).filter(Boolean).slice(0, 2);
  const out: MovePart = {
    state: 'ok',
    at: now,
    kindLabel: KIND_LABEL[open.kind],
    leagueName: clean(open.league_name, 40),
    headline: clean(open.headline, 90),
    link: buildWidgetLink('move', {
      leagueId: open.league_id,
      page: PAGES.includes(open.route as WidgetMovePage) ? (open.route as WidgetMovePage) : KIND_PAGE[open.kind],
    }),
  };
  if (reason) out.reason = reason;
  if (initials.length) out.initials = initials;
  if (Number.isFinite(deadlineAt)) {
    out.deadlineAt = deadlineAt;
    out.deadlineText = formatDeadline(deadlineAt);
  }
  return out;
}

function buildAlerts(
  now: number,
  league: OwnLeagueInput | null,
  f: Fetched<AlertsInput>,
  prev: AlertsPart | undefined,
): AlertsPart {
  if (!league) return { state: 'no_leagues', at: now, link: buildWidgetLink('add-league') };
  if (f.status === 'missing') return { state: 'coming_soon', at: now, link: buildWidgetLink('open') };
  if (f.status === 'failed') return prev ?? { state: 'not_ready', at: now, link: buildWidgetLink('open') };
  const link = buildWidgetLink('alerts', { leagueId: league.league_id });
  const usable = f.data.items.filter((i) => !!i.title && i.title.trim() !== '');
  if (!usable.length) return { state: 'all_clear', at: now, leagueName: clean(league.league_name, 40), link };
  const unread = usable.filter((i) => !i.read);
  const ordered = [...unread, ...usable.filter((i) => i.read)].slice(0, 3);
  return {
    state: 'ok',
    at: now,
    leagueName: clean(league.league_name, 40),
    newCount: unread.length,
    items: ordered.map((i) => {
      const title = clean(i.title, 80);
      return { title, injury: injurySeverity(title, i.event_type) };
    }),
    link,
  };
}

/** The snapshot to write. Signed out: an empty marker, never any league data. */
export function buildHomeWidgetSnapshot(input: BuildInput): HomeWidgetSnapshot {
  if (!input.signedIn) return signedOutSnapshot(input.now);
  const league = pickLeague(input.leagues, input.lastLeagueId);
  const prev = input.previous?.signedIn ? input.previous : null;
  const matchup = buildMatchup(input.now, league, input.matchup, prev?.matchup);
  const gameState = input.matchup.status === 'ok' ? input.matchup.data.game_state : null;
  return {
    v: HOME_WIDGET_SCHEMA,
    signedIn: true,
    updatedAt: input.now,
    staleAfterMs: staleLimit(input.now, gameState),
    matchup,
    move: buildMove(input.now, input.leagues, input.moves, prev?.move),
    alerts: buildAlerts(input.now, league, input.alerts, prev?.alerts),
  };
}
