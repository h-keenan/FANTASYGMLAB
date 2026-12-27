/**
 * The Desk's view model: everything the Desk shows, derived from GET /v1/leagues-glance. Pure and platform-free;
 * byte-identical twin of mobile/src/lib/desk.ts (web and app adapt `route` kinds to their own URLs and screens).
 *
 * Rules: only real data. Every new field is optional (an older server sends none of them), so a league degrades to its
 * record plus whatever else it has, and a slot with no data is left out instead of filled. Names are "J. Surname".
 * Read-only product: action wording is the existing wording, never "swap".
 */
import { shortPlayerName } from "./playerNameDisplay.ts";
import type { DeskAvailability } from "./deskSections.ts";

export interface GlanceMatchup {
  week?: number;
  /** live | final | pregame | between_games | bye | unknown */
  status?: string;
  /** winning | losing | tied, only once a game has started. */
  result?: "winning" | "losing" | "tied" | null;
  opponent_name?: string;
  points?: number | null;
  opponent_points?: number | null;
  projected_points?: number | null;
  opponent_projected_points?: number | null;
  next_kickoff_at?: string | null;
}
export type GlanceActionRoute = "matchup" | "waivers" | "trade_hub";
export interface GlanceAction {
  kind: "lineup" | "waiver" | "trade";
  headline: string;
  why: string;
  route: GlanceActionRoute;
  player_id: string;
}
export interface GlancePlayerToday {
  player_id: string;
  name: string;
  position: string;
  team: string;
  status: "live" | "upcoming";
  kickoff_at: string | null;
  /** This week's points so far (live starters only; absent on an older server). */
  points?: number | null;
}
/** One NFL game your players are in. Scores only once started; `label` is the clock ("Q4 2:11", "Final"). */
export interface GlanceGame {
  away: string;
  home: string;
  away_score: number | null;
  home_score: number | null;
  state: "pre" | "in" | "post" | string;
  label: string | null;
}
export interface GlanceLeagueLike {
  league_id: string;
  league_name: string;
  team_name?: string;
  platform?: string;
  record?: { record_label: string; wins: number; losses: number; ties: number; standing_rank: number | null; team_count: number; standings_available: boolean } | null;
  waiver?: { player_id: string; name: string; position: string; team: string; reason: string } | null;
  trade?: { headline: string; partner_team_name: string } | null;
  news?: { news_count: number; injury_count: number } | null;
  need?: { label: string; value: string } | null;
  matchup?: GlanceMatchup | null;
  action?: GlanceAction | null;
  /** Whether this week's lineup is set (the Dashboard's own verdict). Absent on an older server. */
  lineup?: { set: boolean } | null;
  playing_today?: GlancePlayerToday[] | null;
}
export interface GlanceFailedLike {
  league_id: string;
  league_name: string;
  reason: string;
}
export interface GlanceLike {
  is_premium?: boolean;
  leagues: GlanceLeagueLike[];
  failed_leagues?: GlanceFailedLike[];
  /** Additive live fields; an older server sends neither. */
  nfl_games?: GlanceGame[] | null;
  updated_at?: string | null;
}

export type DeskRowState = "winning" | "losing" | "tied" | "won" | "lost" | "live" | "kickoff" | "bye" | "record" | "failed" | "unavailable";

export interface DeskLeagueRow {
  leagueId: string;
  name: string;
  state: DeskRowState;
  /** The word under the name: Winning, Losing, Tied, Tonight, Won, Lost, or the record. */
  label: string;
  /** Your score and theirs as shown (one decimal). Only once a game has started. */
  mine: string | null;
  theirs: string | null;
  /** "8:20 PM" before kickoff. Replaces the scores; never "0.0 to 0.0". */
  kickoff: string | null;
  /** One short line of context: the opponent, or what matters now when there are no scores. */
  detail: string;
  /** A failed row retries on its own; the rest of the Desk is untouched. */
  failed: boolean;
  /** Where a tap goes: that league's own page. Null for a league we cannot open (imported leagues). */
  opens: boolean;
}

export interface DeskOptions {
  now?: Date;
  beginner?: boolean;
  timeZone?: string;
}

const WORDS = {
  advanced: { winning: "Winning", losing: "Losing", tied: "Tied", won: "Won", lost: "Lost", live: "Live", bye: "Bye week" },
  beginner: { winning: "You're winning", losing: "You're behind", tied: "Tied", won: "You won", lost: "You lost", live: "Playing now", bye: "No game this week" },
} as const;

export function formatKickoff(iso: string | null | undefined, timeZone?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(d);
}

function dayKey(d: Date, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(d);
}

/** "Tonight" (today, evening), "Today", or the weekday for a later kickoff. */
export function kickoffLabel(iso: string, opts: DeskOptions = {}): string {
  const d = new Date(iso);
  const now = opts.now ?? new Date();
  if (dayKey(d, opts.timeZone) === dayKey(now, opts.timeZone)) {
    const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: opts.timeZone }).format(d));
    return hour >= 17 ? "Tonight" : "Today";
  }
  return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: opts.timeZone }).format(d);
}

const score = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) ? n.toFixed(1) : null);

function recordDetail(l: GlanceLeagueLike): string {
  const r = l.record;
  const parts: string[] = [];
  if (r?.standings_available && r.standing_rank && r.team_count) parts.push(`${ordinal(r.standing_rank)} of ${r.team_count}`);
  if (l.need?.value) parts.push(`${l.need.label || "Needs"}: ${l.need.value}`);
  return parts.join(", ");
}

export function ordinal(value: number): string {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  return `${value}${["th", "st", "nd", "rd"][value % 10 > 3 ? 0 : value % 10] ?? "th"}`;
}

export function deskLeagueRow(l: GlanceLeagueLike, opts: DeskOptions = {}): DeskLeagueRow {
  const words = opts.beginner ? WORDS.beginner : WORDS.advanced;
  const base = { leagueId: l.league_id, name: l.league_name || l.team_name || "League", failed: false, opens: !l.platform };
  const m = l.matchup;
  const detailOpp = m?.opponent_name ? `vs ${m.opponent_name}` : "";
  if (m && m.status === "bye") return { ...base, state: "bye", label: words.bye, mine: null, theirs: null, kickoff: null, detail: l.record?.record_label ?? "" };
  if (m && m.result && m.points != null && m.opponent_points != null) {
    const final = m.status === "final";
    const state: DeskRowState = final ? (m.result === "winning" ? "won" : m.result === "losing" ? "lost" : "tied") : m.result;
    return { ...base, state, label: words[state as keyof typeof words] ?? words.live, mine: score(m.points), theirs: score(m.opponent_points), kickoff: null, detail: detailOpp };
  }
  if (m && m.next_kickoff_at && (m.status === "pregame" || m.status === "between_games")) {
    const when = formatKickoff(m.next_kickoff_at, opts.timeZone);
    if (when) return { ...base, state: "kickoff", label: kickoffLabel(m.next_kickoff_at, opts), mine: null, theirs: null, kickoff: when, detail: detailOpp };
  }
  // Off-season, an older server, or an imported league: the record and what matters now.
  const record = l.record?.record_label ?? "";
  return { ...base, state: "record", label: record || "Connected", mine: null, theirs: null, kickoff: null, detail: recordDetail(l) };
}

export function deskFailedRow(f: GlanceFailedLike): DeskLeagueRow {
  const unavailable = f.reason === "espn_not_supported";
  return {
    leagueId: f.league_id,
    name: f.league_name || "League",
    state: unavailable ? "unavailable" : "failed",
    label: unavailable ? "Not available here yet" : f.reason === "timed_out" ? "Taking too long. Try again." : "Could not load. Try again.",
    mine: null,
    theirs: null,
    kickoff: null,
    detail: "",
    failed: !unavailable,
    opens: false,
  };
}

export function deskLeagueRows(g: GlanceLike, opts: DeskOptions = {}): DeskLeagueRow[] {
  return [...g.leagues.map((l) => deskLeagueRow(l, opts)), ...(g.failed_leagues ?? []).map(deskFailedRow)];
}

/** The one plain line under the title. */
export function deskSummary(rows: DeskLeagueRow[], opts: DeskOptions = {}): string {
  const live = rows.filter((r) => !r.failed && r.state !== "unavailable");
  if (live.length === 0) return rows.length ? "Some leagues could not load" : "";
  const decided = live.filter((r) => ["winning", "losing", "tied", "won", "lost"].includes(r.state));
  const winning = decided.filter((r) => r.state === "winning" || r.state === "won").length;
  if (decided.length > 0) {
    if (live.length === 1) {
      const s = decided[0].state;
      return s === "winning" || s === "won" ? "Winning this week" : s === "tied" ? "Tied this week" : "Behind this week";
    }
    return `Winning ${winning} of ${live.length} this week`;
  }
  const kickoffs = live.filter((r) => r.state === "kickoff");
  if (kickoffs.length > 0) {
    if (live.length === 1) return `Kickoff ${kickoffs[0].kickoff}`;
    return opts.beginner ? "Games start soon" : `${kickoffs.length} of ${live.length} leagues kick off soon`;
  }
  return live.length === 1 ? "Off-season" : `${live.length} leagues, off-season`;
}

export interface DeskActionItem {
  id: string;
  kind: GlanceAction["kind"];
  headline: string;
  why: string;
  leagueId: string;
  leagueName: string;
  route: GlanceActionRoute;
  playerId: string;
}

const KIND_ORDER: Record<string, number> = { lineup: 0, waiver: 1, trade: 2 };

/** The few most important actions across leagues: lineup problems first, then adds, then trades. */
export function deskActions(g: GlanceLike, cap = 4): DeskActionItem[] {
  const items: DeskActionItem[] = [];
  for (const l of g.leagues) {
    const a = l.action;
    if (!a || !a.headline) continue;
    items.push({ id: `${l.league_id}:${a.kind}`, kind: a.kind, headline: a.headline, why: a.why, leagueId: l.league_id, leagueName: l.league_name, route: a.route, playerId: a.player_id });
  }
  return items.sort((x, y) => (KIND_ORDER[x.kind] ?? 9) - (KIND_ORDER[y.kind] ?? 9)).slice(0, cap);
}

export interface DeskPlayerOn {
  playerId: string;
  name: string;
  detail: string;
  live: boolean;
  leagueNames: string[];
  leagueIds: string[];
  team: string;
  /** Kickoff time (ISO) when known. */
  kickoff: string | null;
  /** Points so far this week; null when we do not have them. */
  points: number | null;
}

/** Your starters playing now or later today, each player once even when he is in several leagues. */
export function deskPlayersOn(g: GlanceLike, opts: DeskOptions = {}): DeskPlayerOn[] {
  const byId = new Map<string, DeskPlayerOn>();
  for (const l of g.leagues) {
    for (const p of l.playing_today ?? []) {
      if (!p.player_id) continue;
      const seen = byId.get(p.player_id);
      if (seen) {
        if (!seen.leagueNames.includes(l.league_name)) {
          seen.leagueNames.push(l.league_name);
          seen.leagueIds.push(l.league_id);
        }
        continue;
      }
      const when = p.status === "live" ? "Playing now" : (formatKickoff(p.kickoff_at, opts.timeZone) ?? "Later today");
      byId.set(p.player_id, { playerId: p.player_id, name: shortPlayerName(p.name), detail: [p.team, when].filter(Boolean).join(", "), live: p.status === "live", leagueNames: [l.league_name], leagueIds: [l.league_id], team: p.team, kickoff: p.kickoff_at, points: typeof p.points === "number" && Number.isFinite(p.points) ? p.points : null });
    }
  }
  return [...byId.values()].sort((a, b) => Number(b.live) - Number(a.live));
}

export interface DeskIdeaItem {
  id: string;
  title: string;
  detail: string;
  leagueId: string;
  leagueName: string;
  playerId?: string;
}

export function deskTradeIdeas(g: GlanceLike): DeskIdeaItem[] {
  return g.leagues.flatMap((l) => (l.trade?.headline ? [{ id: `${l.league_id}:trade`, title: l.trade.headline, detail: l.league_name, leagueId: l.league_id, leagueName: l.league_name }] : []));
}

export function deskWaiverTargets(g: GlanceLike): DeskIdeaItem[] {
  return g.leagues.flatMap((l) =>
    l.waiver?.name ? [{ id: `${l.league_id}:waiver`, title: shortPlayerName(l.waiver.name), detail: `Open in ${l.league_name}`, leagueId: l.league_id, leagueName: l.league_name, playerId: l.waiver.player_id }] : [],
  );
}

/** One line per league that has roster news or injuries ("Work League: 3 news, 1 injury"). */
export function deskNews(g: GlanceLike): DeskIdeaItem[] {
  return g.leagues.flatMap((l) => {
    const n = l.news;
    if (!n || (n.news_count <= 0 && n.injury_count <= 0)) return [];
    const parts = [n.news_count > 0 ? `${n.news_count} news` : "", n.injury_count > 0 ? `${n.injury_count} ${n.injury_count === 1 ? "injury" : "injuries"}` : ""].filter(Boolean);
    return [{ id: `${l.league_id}:news`, title: parts.join(", "), detail: l.league_name, leagueId: l.league_id, leagueName: l.league_name }];
  });
}

export function deskAvailability(g: GlanceLike | null): DeskAvailability {
  if (!g) return { matchups: false, actions: false, playersToday: false, tradeIdeas: false, waivers: false, news: false };
  return {
    matchups: g.leagues.length + (g.failed_leagues?.length ?? 0) > 0,
    actions: deskActions(g, 1).length > 0,
    playersToday: deskPlayersOn(g).length > 0,
    tradeIdeas: deskTradeIdeas(g).length > 0,
    waivers: deskWaiverTargets(g).length > 0,
    news: deskNews(g).length > 0,
  };
}

export type DeskScreenState = "loading" | "offline" | "no_league" | "ready";

/** Which Desk to draw. Offline with a cached read still draws it (`cached`); offline with nothing says so. */
export function deskScreenState(input: { glance: GlanceLike | null; loading: boolean; offline: boolean; savedLeagueCount: number | null }): DeskScreenState {
  if (input.glance && (input.glance.leagues.length > 0 || (input.glance.failed_leagues?.length ?? 0) > 0)) return "ready";
  if (input.offline && !input.glance) return "offline";
  if (input.loading || input.savedLeagueCount === null) return "loading";
  return input.savedLeagueCount === 0 && (input.glance?.leagues.length ?? 0) === 0 ? "no_league" : "ready";
}

/** The Beginner Desk applies to these two answers; an unanswered account gets the advanced one. */
export function isBeginnerMode(level: string | null | undefined): boolean {
  return level === "beginner" || level === "new_to_fantasy";
}

/**
 * The current server is older than the glance additions: for a Free account it sends only an upsell and no leagues.
 * Every saved league the glance did not return still gets a bare row (its name, opening its own page), so the Desk never
 * drops a league. A league the glance returned as failed keeps its failed row.
 */
export function withSavedLeagues(g: GlanceLike | null, saved: Array<{ league_id: string; league_name: string | null }>): GlanceLike {
  const base: GlanceLike = g ?? { leagues: [], failed_leagues: [] };
  const have = new Set([...base.leagues.map((l) => l.league_id), ...(base.failed_leagues ?? []).map((f) => f.league_id)]);
  const extra = saved.filter((s) => s.league_id && !have.has(s.league_id)).map((s): GlanceLeagueLike => ({ league_id: s.league_id, league_name: s.league_name || s.league_id }));
  return { ...base, leagues: [...base.leagues, ...extra], failed_leagues: base.failed_leagues ?? [] };
}
