/**
 * The Desk's view model: everything the home screen shows, decided from the three reads (glance, moves, live) as plain data.
 * Pure (no React Native), so it runs under node --test. Only real data goes in: a missing part yields no part, never a fake zero.
 *
 * The headline is the one decision worth knowing about, in this order: a live scoring play of yours, a league with a game
 * going, the next kickoff, your top move, last result, and always a line after those (never an empty hero).
 */
import { ordinal } from './leaguesGlance.ts';
import { shortPlayerName } from './playerNameDisplay.ts';
import { TEAM_COLORS } from './teamColors.ts';
import { canonicalTeamCode } from './teamBlockColors.ts';
import type { DeskEvent, DeskGame, DeskLeague, DeskLegacyGame, DeskGlance, DeskLive, DeskMoves, DeskMove, DeskRecord, DeskSnapshot } from './deskTypes.ts';

export type DeskMode = 'beginner' | 'advanced';

/** Beginner and "new to fantasy" answers get the simple Desk; null (never answered) and advanced get the full one. */
export function deskMode(level: string | null | undefined): DeskMode {
  return level === 'beginner' || level === 'new_to_fantasy' ? 'beginner' : 'advanced';
}

export const points1 = (n: number): string => n.toFixed(1);
export const signedPoints = (n: number): string => `${n < 0 ? '-' : '+'}${Math.abs(n).toFixed(1)}`;

function parseTime(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

const timeOnly = (d: Date) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** "7:20 PM" today, "Sun 1:00 PM" within the week, "Jan 4, 1:00 PM" beyond. */
export function kickoffText(iso: string | null | undefined, now: number): string | null {
  const t = parseTime(iso);
  if (t == null) return null;
  const d = new Date(t);
  if (d.toDateString() === new Date(now).toDateString()) return timeOnly(d);
  const days = (t - now) / 86_400_000;
  if (days > -1 && days < 6) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${timeOnly(d)}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${timeOnly(d)}`;
}

function kickoffLong(iso: string, now: number): string | null {
  const t = parseTime(iso);
  if (t == null) return null;
  const d = new Date(t);
  if (d.toDateString() === new Date(now).toDateString()) return `today at ${timeOnly(d)}`;
  return `${d.toLocaleDateString('en-US', { weekday: 'long' })} at ${timeOnly(d)}`;
}

/** "3rd of 12, playoff seed #3": the server's own words after the place, lower-cased. Just the record before standings are real. */
export function standingLine(record: DeskRecord | null | undefined): string | null {
  if (!record) return null;
  if (!record.standings_available || !record.standing_rank) return record.record_label || null;
  const place = record.team_count ? `${ordinal(record.standing_rank)} of ${record.team_count}` : ordinal(record.standing_rank);
  const status = (record.playoff_status ?? '').trim();
  const text = status ? `${place}, ${status.charAt(0).toLowerCase()}${status.slice(1)}` : place;
  return record.record_label ? `${record.record_label}, ${text}` : text;
}

export interface DeskLeagueView {
  id: string;
  name: string;
  standing: string | null;
  mine: string | null;
  theirs: string | null;
  leading: boolean;
  /** Shown on the right when there is no score yet ("7:20 PM", "Bye week"). */
  trailing: string | null;
  label: string;
}

export function leagueView(l: DeskLeague, now: number): DeskLeagueView {
  const m = l.matchup;
  const started = m?.points != null && m?.opponent_points != null;
  const standing = standingLine(l.record);
  let trailing: string | null = null;
  if (!started && m) trailing = m.status === 'bye' ? 'Bye week' : kickoffText(m.next_kickoff_at, now);
  const mine = started ? points1(m!.points as number) : null;
  const theirs = started ? points1(m!.opponent_points as number) : null;
  const leading = started && m?.result === 'winning';
  const parts = [l.league_name, standing ?? '', started ? `you ${mine}, opponent ${theirs}` : (trailing ?? '')].filter(Boolean);
  return { id: l.league_id, name: l.league_name, standing, mine, theirs, leading, trailing, label: parts.join(', ') };
}

export interface DeskPlayerView {
  id: string;
  name: string;
  team: string;
  position: string;
  points: string | null;
  when: string | null;
  leagueName: string;
  leagueId: string;
}

/** Your players live or playing today, one row per player (in two leagues: once, with the higher live points). */
export function playerViews(leagues: DeskLeague[], now: number): DeskPlayerView[] {
  type Row = DeskPlayerView & { raw: number | null; live: boolean };
  const by = new Map<string, Row>();
  for (const league of leagues) {
    for (const p of league.playing_today ?? []) {
      if (!p.player_id) continue;
      const raw = typeof p.points === 'number' ? p.points : null;
      const live = p.status === 'live';
      const row: Row = {
        id: p.player_id,
        name: shortPlayerName(p.name),
        team: (p.team ?? '').toUpperCase(),
        position: p.position ?? '',
        points: raw != null ? points1(raw) : null,
        when: live ? null : kickoffText(p.kickoff_at, now),
        leagueName: league.league_name,
        leagueId: league.league_id,
        raw,
        live,
      };
      const prev = by.get(p.player_id);
      if (!prev || (raw ?? -Infinity) > (prev.raw ?? -Infinity)) by.set(p.player_id, row);
    }
  }
  return [...by.values()]
    .sort((a, b) => Number(b.live) - Number(a.live) || (b.raw ?? -Infinity) - (a.raw ?? -Infinity) || a.name.localeCompare(b.name))
    .map(({ raw: _raw, live: _live, ...row }) => row);
}

export interface DeskGameView {
  id: string;
  away: string;
  home: string;
  awayScore: string | null;
  homeScore: string | null;
  status: string;
  live: boolean;
  final: boolean;
  yourPlayers: number;
  awayColor: string | null;
  homeColor: string | null;
  label: string;
  game: DeskGame;
}

const LIVE_STATES = new Set(['live', 'halftime', 'delayed']);

function legacyToGame(g: DeskLegacyGame): DeskGame {
  const state = g.state === 'in' ? 'live' : g.state === 'post' ? 'final' : 'before';
  return {
    game_id: `legacy_${g.away}_${g.home}`,
    away: g.away,
    home: g.home,
    state,
    label: g.label ?? null,
    away_score: g.away_score ?? null,
    home_score: g.home_score ?? null,
    scores_available: g.away_score != null,
    has_your_starters: true,
  };
}

/** True when two games are the same pairing (away at home), whatever each feed calls the ids or spells the team codes ("JAC" and "JAX"). */
export function sameGame(a: { away: string; home: string }, b: { away: string; home: string }): boolean {
  return canonicalTeamCode(a.away) === canonicalTeamCode(b.away) && canonicalTeamCode(a.home) === canonicalTeamCode(b.home);
}

/** The server's id for a game: `{season}_{week:02d}_{AWAY}_{HOME}`; null when the season or week is not really known. Never guesses. */
export function serverGameId(season: number | null | undefined, week: number | null | undefined, away: string, home: string): string | null {
  if (!Number.isInteger(season) || !Number.isInteger(week) || (season as number) < 2000 || (week as number) < 1) return null;
  return `${season}_${String(week).padStart(2, '0')}_${away.trim().toUpperCase()}_${home.trim().toUpperCase()}`;
}

const SERVER_GAME_ID = /^\d{4}_\d{2}_[A-Z0-9]+_[A-Z0-9]+$/;

/** The id the key-players read can be asked for, or null for a made-up one (`legacy_AWAY_HOME`) that is bound to answer 404. */
export function keyPlayersGameId(id: string | null | undefined): string | null {
  return id && SERVER_GAME_ID.test(id) ? id : null;
}

/** This week's NFL games: the live feed's full list when the server has it, else the glance's own (games your players are in). */
export function gameViews(live: DeskLive | null, glance: DeskGlance | null, now: number): DeskGameView[] {
  const games = live?.games?.length ? live.games : (glance?.nfl_games ?? []).map(legacyToGame);
  const views = games.map((g): DeskGameView => {
    const isLive = LIVE_STATES.has(g.state ?? '');
    const isFinal = g.state === 'final';
    const hasScore = g.away_score != null && g.home_score != null && (isLive || isFinal || Boolean(g.scores_available));
    const status = isFinal ? 'Final' : isLive ? (g.state === 'halftime' ? 'Halftime' : g.state === 'delayed' ? 'Delayed' : g.label || 'Live') : (kickoffText(g.kickoff_at, now) ?? g.label ?? 'Upcoming');
    const yours = g.your_starters?.length ?? (g.has_your_starters ? 1 : 0);
    return {
      id: g.game_id,
      away: g.away,
      home: g.home,
      awayScore: hasScore ? String(g.away_score) : null,
      homeScore: hasScore ? String(g.home_score) : null,
      status,
      live: isLive,
      final: isFinal,
      yourPlayers: yours,
      awayColor: TEAM_COLORS[g.away] ?? null,
      homeColor: TEAM_COLORS[g.home] ?? null,
      label: `${g.away} at ${g.home}, ${status}${hasScore ? `, ${g.away_score} to ${g.home_score}` : ''}`,
      game: g,
    };
  });
  const rank = (v: DeskGameView) => (v.live ? 0 : v.final ? 2 : 1);
  return views
    .map((v, i) => ({ v, i }))
    .sort((a, b) => rank(a.v) - rank(b.v) || Number(b.v.yourPlayers > 0) - Number(a.v.yourPlayers > 0) || a.i - b.i)
    .map(({ v }) => v)
    .slice(0, 16);
}

/** Strength of a team color over the dark game card; at this strength white, light grey and the live-clock blue all clear 4.5:1 for all 32 teams (deskContrast.test.ts). */
export const GAME_TINT_ALPHA = 0.3;

/** A team colour at an alpha: hsl(h s% l%) from lib/teamColors or #rrggbb from lib/teamBlockColors. No colour: a faint white. */
export function tint(color: string | null, alpha: number): string {
  const m = color?.match(/hsl\((\d+)\s+(\d+)%\s+(\d+)%\)/);
  const hex = color?.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  return m ? `hsla(${m[1]}, ${m[2]}%, ${m[3]}%, ${alpha})` : `rgba(255,255,255,${alpha / 4})`;
}

export interface DeskHeadline {
  kind: 'event' | 'live' | 'kickoff' | 'move' | 'result' | 'connect' | 'offseason' | 'quiet' | 'unavailable';
  title: string;
  /** A leading "+7.4" token, split out so the screen can color it green. */
  lead: string | null;
  detail: string;
  /** The team whose color the lights flash. */
  flashTeam: string | null;
}

export interface DeskHeadlineInput {
  glance: DeskGlance | null;
  moves: DeskMoves | null;
  live: DeskLive | null;
  now: number;
  glanceLoaded: boolean;
}

/** The newest event that touches one of your leagues, withdrawn ones removed. */
export function latestEvent(live: DeskLive | null): DeskEvent | null {
  if (!live || live.state === 'offseason') return null;
  const gone = new Set(live.withdrawn_ids ?? []);
  const items = (live.events ?? []).filter((e) => !gone.has(e.id) && (e.leagues?.length ?? 0) > 0);
  if (!items.length) return null;
  return items.reduce((a, b) => ((parseTime(b.noticed_at) ?? 0) > (parseTime(a.noticed_at) ?? 0) ? b : a));
}

function openMoves(moves: DeskMoves | null): DeskMove[] {
  if (!moves || moves.state !== 'moves') return [];
  return (moves.moves ?? []).filter((m) => !m.done);
}

function nextKickoff(leagues: DeskLeague[], games: DeskGame[], now: number): { at: string; yours: number } | null {
  let best: { t: number; at: string } | null = null;
  const consider = (at: string | null | undefined) => {
    const t = parseTime(at);
    if (t != null && t > now && (!best || t < best.t)) best = { t, at: at as string };
  };
  for (const l of leagues) {
    consider(l.matchup?.next_kickoff_at);
    for (const p of l.playing_today ?? []) if (p.status === 'upcoming') consider(p.kickoff_at);
  }
  for (const g of games) if (g.state === 'before' || !g.state) consider(g.kickoff_at);
  const found = best as { t: number; at: string } | null;
  if (!found) return null;
  const ids = new Set<string>();
  for (const g of games) if (parseTime(g.kickoff_at) === found.t) for (const s of g.your_starters ?? []) ids.add(s.player_id);
  for (const l of leagues) for (const p of l.playing_today ?? []) if (parseTime(p.kickoff_at) === found.t) ids.add(p.player_id);
  return { at: found.at, yours: ids.size };
}

const EVENT_LEAGUE_ORDER = ['helps_you', 'helps_opponent'];

/** One scoring play as the headline, worded for whom it helps. Only a play that helps you is green and flashes; "about" for approximate plays. */
export function eventHeadline(event: DeskEvent): DeskHeadline {
  const all = event.leagues ?? [];
  const rank = (l: { effect?: string | null }) => (l.effect ? EVENT_LEAGUE_ORDER.indexOf(l.effect) : 2);
  const sorted = [...all].sort((x, y) => rank(x) - rank(y));
  const main = sorted[0];
  const title = (event.headline ?? '').trim() || `${shortPlayerName(event.name ?? '')} scores`;
  if (!main) return { kind: 'event', title, lead: null, detail: '', flashTeam: null };
  const pts = typeof main.points === 'number' && Math.abs(main.points) >= 0.05 ? main.points : null;
  const helpsYou = main.effect === 'helps_you';
  const lead = helpsYou && pts != null ? `${event.approx ? 'About ' : ''}${signedPoints(Math.abs(pts))}` : null;
  let detail: string;
  if (main.side === 'opponent') detail = `Your opponent's player in ${main.league_name}. ${helpsYou ? 'That helps you.' : main.effect ? 'That helps them.' : ''}`.trim();
  else if (main.effect === 'helps_opponent') detail = `in ${main.league_name}. That costs you points.`;
  else detail = `in ${main.league_name}.`;
  if (!helpsYou && pts != null && event.approx) detail = `About ${points1(Math.abs(pts))} points. ${detail}`;
  const hurt = sorted.slice(1).filter((l) => l.effect === 'helps_opponent').map((l) => l.league_name);
  if (helpsYou && hurt.length) detail += ` It helps your opponent in ${hurt.join(' and ')}.`;
  if (event.corrected) detail += ' Corrected.';
  return { kind: 'event', title, lead, detail, flashTeam: helpsYou ? (event.team ?? null) : null };
}

export function deskHeadline(input: DeskHeadlineInput): DeskHeadline {
  const { glance, moves, live, now } = input;
  if (!glance) {
    return { kind: 'unavailable', title: 'Your Desk could not load', lead: null, detail: 'Check your connection, then pull down to try again.', flashTeam: null };
  }
  const leagues = glance.leagues ?? [];
  const isLive = live?.state === 'live' || leagues.some((l) => l.matchup?.status === 'live');

  const event = isLive ? latestEvent(live) : null;
  if (event) return eventHeadline(event);

  const liveLeague = leagues.find((l) => l.matchup?.status === 'live' && l.matchup.points != null && l.matchup.opponent_points != null);
  if (liveLeague) {
    const m = liveLeague.matchup!;
    const verb = m.result === 'winning' ? `You lead in ${liveLeague.league_name}` : m.result === 'losing' ? `You trail in ${liveLeague.league_name}` : `Tied in ${liveLeague.league_name}`;
    return { kind: 'live', title: 'Games are live', lead: null, detail: `${verb}, ${points1(m.points as number)} to ${points1(m.opponent_points as number)}.`, flashTeam: null };
  }

  const upcoming = nextKickoff(leagues, live?.games ?? [], now);
  const when = upcoming ? kickoffLong(upcoming.at, now) : null;
  if (upcoming && when) {
    const n = upcoming.yours;
    return { kind: 'kickoff', title: `Next kickoff ${when}`, lead: null, detail: n ? `${n} of your players ${n === 1 ? 'plays' : 'play'} then.` : 'Nothing to set until then.', flashTeam: null };
  }

  const first = openMoves(moves)[0];
  if (first) return { kind: 'move', title: first.headline, lead: null, detail: [first.league_name, first.reason].filter(Boolean).join(': '), flashTeam: null };

  const done = leagues.find((l) => l.matchup?.status === 'final' && l.matchup.points != null && l.matchup.opponent_points != null && l.matchup.result);
  if (done) {
    const m = done.matchup!;
    const verb = m.result === 'winning' ? 'You won' : m.result === 'losing' ? 'You lost' : 'You tied';
    return { kind: 'result', title: `${verb} in ${done.league_name}`, lead: null, detail: `${points1(m.points as number)} to ${points1(m.opponent_points as number)}.`, flashTeam: null };
  }

  if (live?.state === 'offseason') {
    const inPlay = live.phase === 'postseason' || live.phase === 'preseason';
    const waiting = leagues.length ? 'Your leagues are waiting for the season.' : 'Connect a league or play a practice season while you wait.';
    return { kind: 'offseason', title: 'No games this week', lead: null, detail: inPlay && live.message ? live.message : waiting, flashTeam: null };
  }
  if (leagues.length === 0) {
    return { kind: 'connect', title: 'Connect your first league', lead: null, detail: 'Bring in a league, try the sample league, or play a practice season.', flashTeam: null };
  }
  return { kind: 'quiet', title: 'Nothing needs you right now', lead: null, detail: leagues.length ? 'Your leagues are set.' : '', flashTeam: null };
}

export interface MovesPanelView {
  count: number;
  first: string | null;
  note: string | null;
}

/** The Moves panel: how many open moves and the first one. Null (panel hidden) when the server gave no usable moves read. */
export function movesPanel(moves: DeskMoves | null): MovesPanelView | null {
  if (!moves || moves.state === 'unavailable' || moves.state === 'no_leagues') return null;
  const open = openMoves(moves);
  if (moves.state === 'moves' && open.length) {
    return { count: typeof moves.open_count === 'number' ? moves.open_count : open.length, first: open[0].headline, note: null };
  }
  const note = moves.state === 'all_done' ? 'All checked off' : moves.state === 'off_season' ? 'Season not started' : 'Nothing needs you';
  return { count: 0, first: null, note };
}

/** Where a move opens: the league's own page for its kind. */
export function moveDestination(move: Pick<DeskMove, 'route' | 'league_id' | 'league_name' | 'kind'>): { name: 'Matchup' | 'Waivers' | 'Trades'; params: { leagueId: string; leagueName: string } } {
  const params = { leagueId: move.league_id, leagueName: move.league_name };
  const route = move.route ?? (move.kind === 'waiver' ? 'waivers' : move.kind === 'trade' ? 'trade_hub' : 'matchup');
  if (route === 'waivers') return { name: 'Waivers', params };
  if (route === 'trade_hub') return { name: 'Trades', params };
  return { name: 'Matchup', params };
}

export interface DeskScreenState {
  loading: boolean;
  noLeagues: boolean;
  offseason: boolean;
  upsell: { title: string; body: string } | null;
  failedLeagues: string[];
}

export function screenState(glance: DeskGlance | null, live: DeskLive | null, glanceLoaded: boolean, glanceFailed: boolean): DeskScreenState {
  const leagues = glance?.leagues ?? [];
  // The server sends the Pro upsell to EVERY Free account, with or without leagues, so an upsell says nothing about
  // whether the account has a league. Zero cards, no failed cards and a read that worked is what "no leagues" means:
  // the start choices show then, and the upsell is only for a Free account that has something to upgrade.
  const noLeagues = glanceLoaded && leagues.length === 0 && !glance?.failed_leagues?.length && glance?.reason !== 'saved_leagues_unavailable';
  return {
    loading: !glance && !glanceLoaded && !glanceFailed,
    noLeagues,
    offseason: live?.state === 'offseason',
    upsell: leagues.length === 0 && !noLeagues && glance?.upsell ? glance.upsell : null,
    failedLeagues: (glance?.failed_leagues ?? []).map((f) => f.league_name).filter(Boolean),
  };
}

/** Beginner Desk: one matchup (the first league with a score, else with a game, else the first). */
export function beginnerLeague(leagues: DeskLeague[]): DeskLeague | null {
  return leagues.find((l) => l.matchup?.points != null) ?? leagues.find((l) => l.matchup) ?? leagues[0] ?? null;
}

export interface FirstStep {
  key: 'connect' | 'sample' | 'practice' | 'guide';
  title: string;
  detail: string;
}

/** First steps for the beginner Desk, from pages the app already has. */
export function firstSteps(hasLeagues: boolean): FirstStep[] {
  const steps: FirstStep[] = hasLeagues
    ? [{ key: 'guide', title: 'Learn how it works', detail: 'A short guide to your first league' }]
    : [
        { key: 'connect', title: 'Connect a league', detail: 'Sleeper, ESPN, Yahoo and more' },
        { key: 'sample', title: 'Try the sample league', detail: 'See every page with example data' },
      ];
  steps.push({ key: 'practice', title: 'Play a practice season', detail: 'Draft a team and learn by playing' });
  return steps;
}

/** The poll interval: the server's hint, never faster than 15 s, null (no polling) without a hint. */
export function pollIntervalMs(hintSeconds: number | null | undefined): number | null {
  if (typeof hintSeconds !== 'number' || !Number.isFinite(hintSeconds) || hintSeconds <= 0) return null;
  return Math.max(15, hintSeconds) * 1000;
}

/** Events not seen before that help you: the lights flash for the newest of them, once each. */
export function newEventsFor(seen: ReadonlySet<string>, live: DeskLive | null): DeskEvent[] {
  if (!live || live.state === 'offseason') return [];
  const gone = new Set(live.withdrawn_ids ?? []);
  return (live.events ?? []).filter((e) => !seen.has(e.id) && !gone.has(e.id) && e.leagues?.some((l) => l.effect === 'helps_you'));
}

/** One honest line about the live feed when it is not fully working, or why some leagues are missing. null when all is well. */
export function liveFeedNote(live: DeskLive | null): string | null {
  if (!live || live.state === 'offseason' || live.state === 'no_leagues') return null;
  const feed = live.events_state;
  if (live.state === 'live' && feed && feed !== 'ok' && feed !== 'quiet' && live.message) return live.message;
  if (live.state === 'live' && feed && feed !== 'ok' && feed !== 'quiet') return 'Live plays are not available right now. Scores still update.';
  const skipped = (live.skipped_leagues ?? []).filter((l) => l.reason !== 'imported_league');
  if (skipped.length) return `Live plays for ${skipped.map((l) => l.league_name).join(', ')} are not available right now.`;
  return null;
}

/** The league the Today button opens: the one used last if it is still one of yours, else the first; null with no leagues (no button). */
export function todayTarget(leagues: readonly { league_id: string; league_name: string }[], lastLeagueId: string | null | undefined): { leagueId: string; leagueName: string } | null {
  if (!leagues.length) return null;
  const pick = leagues.find((l) => l.league_id === lastLeagueId) ?? leagues[0];
  return { leagueId: pick.league_id, leagueName: pick.league_name };
}

/** How one Desk panel stands: ok, soon (the server has not got this yet: 404 or the fields are missing), error (a real failure with nothing saved), loading. */
export type PanelStatus = 'ok' | 'soon' | 'error' | 'loading';

export interface DeskAvailability {
  games: PanelStatus;
  moves: PanelStatus;
  players: PanelStatus;
  /** One calm line when several panels are not there yet; the per-panel lines are then left out. */
  shared: string | null;
  gamesNote: string | null;
  movesNote: string | null;
  playersNote: string | null;
}

interface AvailabilityInput {
  snapshot: DeskSnapshot;
  loaded: Record<'glance' | 'moves' | 'live', boolean>;
  failed: Record<'glance' | 'moves' | 'live', boolean>;
  missing: Record<'glance' | 'moves' | 'live', boolean>;
}

/**
 * Decides, panel by panel, whether something is simply not available from the server yet or really failed, so the Desk never shows
 * a blank panel, a fake zero, "no games" or "no moves" when we just do not know. Offline and signed-out are separate (the Desk's own
 * note and the sign-in screen); this only looks at what the server answered.
 */
export function deskAvailability(s: AvailabilityInput): DeskAvailability {
  const { snapshot: snap, loaded, failed, missing } = s;
  const leagues = snap.glance?.leagues ?? [];
  const status = (part: 'glance' | 'moves' | 'live', hasData: boolean, fieldsOk: boolean): PanelStatus => {
    if (missing[part]) return 'soon';
    if (hasData) return fieldsOk ? 'ok' : 'soon';
    if (failed[part]) return 'error';
    return loaded[part] ? 'soon' : 'loading';
  };
  // Games: the live feed, else the older glance list. Either one is enough.
  const liveGames = snap.live?.games;
  const glanceGames = snap.glance?.nfl_games;
  let games: PanelStatus;
  if (liveGames || glanceGames) games = 'ok';
  else if (snap.live && snap.live.state === 'offseason') games = 'ok';
  else games = status('live', Boolean(snap.live), false);
  const moves: PanelStatus = snap.moves?.state === 'unavailable' ? 'error' : status('moves', Boolean(snap.moves), snap.moves?.state != null);
  const anyPlayingField = leagues.some((l) => Array.isArray(l.playing_today));
  const players: PanelStatus = !snap.glance ? (failed.glance ? 'error' : missing.glance ? 'soon' : loaded.glance ? 'soon' : 'loading') : !leagues.length ? 'ok' : anyPlayingField ? 'ok' : 'soon';
  const soon = [games, moves, players].filter((p) => p === 'soon').length;
  const shared = soon >= 2 ? 'Live scores, moves and your players are not available right now. Pull down to check again.' : null;
  const one = (p: PanelStatus, soonText: string, errText: string) => (shared ? null : p === 'soon' ? soonText : p === 'error' ? errText : null);
  return {
    games,
    moves,
    players,
    shared,
    gamesNote: one(games, 'Live scores are not available right now.', 'Scores could not load. Pull down to try again.'),
    movesNote: one(moves, 'Moves are not available right now.', 'Moves could not load. Pull down to try again.'),
    playersNote: one(players, 'Your players are not available right now.', 'Your players could not load. Pull down to try again.'),
  };
}

/**
 * The moves to show. The server's ranked list wins; until a server has it, the same waiver and trade advice the leagues read already
 * carries (nothing invented, no ranking claimed). `ranked` is false for that fallback, which also cannot be checked off.
 */
export function movesToShow(moves: DeskMoves | null, glance: DeskGlance | null, missing: boolean): { list: DeskMove[]; ranked: boolean } {
  if (moves || !missing) return { list: moves?.moves ?? [], ranked: true };
  const list: DeskMove[] = [];
  for (const l of glance?.leagues ?? []) {
    const w = l.waiver;
    if (w?.player_id && w.name) {
      list.push({ id: `glance-w-${l.league_id}`, league_id: l.league_id, league_name: l.league_name, kind: 'waiver', headline: `Pick up ${shortPlayerName(w.name)}`, reason: w.reason, players: [{ player_id: w.player_id, name: w.name, team: w.team, position: w.position }] });
    }
    if (l.trade?.headline) {
      list.push({ id: `glance-t-${l.league_id}`, league_id: l.league_id, league_name: l.league_name, kind: 'trade', headline: l.trade.headline, reason: l.trade.reason ?? (l.trade.partner_team_name ? `With ${l.trade.partner_team_name}` : undefined) });
    }
  }
  return { list, ranked: false };
}

/** Who a move is about, with the team and position filled in from the leagues read or the live games when the move leaves them out. */
export function movePlayer(move: DeskMove, glance: DeskGlance | null, live: DeskLive | null): { id: string; name: string; team: string | null; position: string | null } | null {
  const p = move.players?.[0];
  if (!p?.player_id) return null;
  let team = p.team ?? null;
  let position = p.position ?? null;
  const fill = (x: { player_id?: string; team?: string; position?: string } | null | undefined) => {
    if (x?.player_id !== p.player_id) return;
    team = team ?? x.team ?? null;
    position = position ?? x.position ?? null;
  };
  for (const l of glance?.leagues ?? []) {
    fill(l.waiver);
    (l.playing_today ?? []).forEach(fill);
  }
  for (const g of live?.games ?? []) (g.your_starters ?? []).forEach(fill);
  return { id: p.player_id, name: p.name, team, position };
}

const MOVE_WORD: Record<string, string> = { lineup: 'Lineup', waiver: 'Waivers', trade: 'Trade' };
export const moveKindWord = (kind: string): string => MOVE_WORD[kind] ?? 'Move';
