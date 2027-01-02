// Twin file: web-next/src/lib/simHomePage.ts and mobile/src/lib/simHomePage.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The Fantasy Sim home (the approved picture "Sim home"): three parts, "Your turn" (only when something waits), "Play" (tiles) and "Your leagues
// and games" (one list with a tag). Everything here is pure: the page gives in what it has read and gets back what to draw. A tile whose
// feature is switched off, still unknown or failed is simply not in the answer, so nothing flashes a loading box and then vanishes. With every
// switch off the answer is the Solo tile and the saved games, the same things people reach today. Real NFL leagues are never part of this.
import { dailyCardKind, type DailyToday, type DailyTodayResponse } from "./simDaily.ts";
import { asGauntlet, type GauntletStateResponse } from "./simGauntlet.ts";
import { simGameLiteLine, type SimGameLite } from "./simGame.ts";
import { awayWarning, leagueFinishLine, leaguesUnavailable, type LeagueAway, type LeagueHomeResponse, type LeagueListResponse, type LeagueSummary } from "./simLeagues.ts";
import type { SimLobby, SimLobbyEnvelope } from "./simLobby.ts";

export const HOME_LIST_SHOWN = 5;
export const HOME_TURN_MAX = 3;
export const HOME_TURN_TITLE = "Your turn";
export const HOME_PLAY_TITLE = "Play";
export const HOME_LIST_TITLE = "Your leagues and games";
export const HOME_SEE_ALL = "See all";
export const HOME_SEE_LESS = "Show fewer";

export type HomeTag = "FRIENDS" | "RANKED" | "SOLO";
export type HomeTileKey = "daily" | "ranked" | "friends" | "solo" | "gauntlet";
export type HomeIcon = "calendar" | "trophy" | "people" | "flash" | "ribbon";

export interface HomeTile {
  key: HomeTileKey;
  title: string;
  line: string;
  icon: HomeIcon;
}

export type HomeTarget =
  | { type: "game"; id: string }
  | { type: "league"; id: string }
  | { type: "lobby"; code: string }
  | { type: "trades"; id: string }
  | { type: "lineup"; id: string }
  /** "I'm here": the one tap that counts as being there for a person who missed a week (the league's check_in command). */
  | { type: "here"; id: string; week: number };

export interface HomeTurnItem {
  key: string;
  title: string;
  line: string;
  button: string;
  target: HomeTarget;
  /** Your team in this league or game: the name and fixed seat its crest is drawn from, so the colour matches every other page. */
  crest: HomeCrest;
}

/** A crest for a row that stands for your team: the name for the letters and the seat (team id or crest slot) for the colour. Seat null = not known yet. */
export interface HomeCrest {
  name: string;
  seat: string | number | null;
}

export interface HomeRow {
  key: string;
  tag: HomeTag;
  title: string;
  line: string;
  /** What the crest is drawn from: your team in it (a solo game carries its seed in the name so two games differ). */
  crest: string;
  /** Your team's seat in it (team id, or the lobby's crest slot before the start): the crest's colour. Null when it is not known (a ranked league that has not started). */
  crestSeat: string | number | null;
  target: HomeTarget;
  /** A finished league you won: the row shows the trophy glyph. */
  won?: boolean;
  /** Solo games only: the game, so the page can offer delete. */
  game?: SimGameLite;
}

export type SourceState<T> = { status: "pending" } | { status: "off" } | { status: "on"; data: T };

export interface HomeSources {
  daily: SourceState<DailyToday>;
  gauntlet: SourceState<NonNullable<ReturnType<typeof asGauntlet>>>;
  ranked: SourceState<true>;
  lobbies: SourceState<true>;
  leagues: SourceState<LeagueSummary[]>;
  myLobbies: SourceState<SimLobby[]>;
  /** League id to the number of trade offers waiting for you. */
  offers: Record<string, number>;
  /** League id to the number of your starting slots that are empty, hurt or on a bye (the league home carries it). */
  gaps: Record<string, number>;
  /** League id to what the league home said about a missed week, and the week to check in for. Only leagues where it said something. */
  away: Record<string, { away: LeagueAway; week: number }>;
  /** True once the per-league reads behind offers, gaps and away have answered (or there are none to ask): "Your turn" is then final, so a page can hold its first draw for it. */
  detailsDone?: boolean;
}

export const EMPTY_SOURCES: HomeSources = {
  daily: { status: "pending" },
  gauntlet: { status: "pending" },
  ranked: { status: "pending" },
  lobbies: { status: "pending" },
  leagues: { status: "pending" },
  myLobbies: { status: "pending" },
  offers: {},
  gaps: {},
  away: {},
  detailsDone: false,
};

export interface HomeModel {
  turn: HomeTurnItem[];
  tiles: HomeTile[];
  rows: HomeRow[];
  /** Rows shown before "See all". */
  shown: HomeRow[];
  hasMore: boolean;
}

function tilesFor(s: HomeSources): HomeTile[] {
  const tiles: HomeTile[] = [];
  if (s.daily.status === "on") {
    const kind = dailyCardKind(s.daily.data.you);
    tiles.push({ key: "daily", title: "Daily Season", line: kind === "continue" ? "Keep playing" : kind === "finished" ? "See the board" : kind === "used" ? "Back tomorrow" : "Play today's", icon: "calendar" });
  }
  if (s.ranked.status === "on") tiles.push({ key: "ranked", title: "Ranked", line: "Win to move up a tier", icon: "trophy" });
  if (s.lobbies.status === "on") tiles.push({ key: "friends", title: "Friends leagues", line: "Start or join a league", icon: "people" });
  tiles.push({ key: "solo", title: "Solo game", line: "Play at your pace", icon: "flash" });
  if (s.gauntlet.status === "on" && ["signup", "waiting", "pool_stage", "knockout"].includes(s.gauntlet.data.stage)) {
    tiles.push({ key: "gauntlet", title: "Gauntlet", line: s.gauntlet.data.stage === "signup" ? "Sign-up is open" : "In progress", icon: "ribbon" });
  }
  return tiles;
}

function leagueRow(l: LeagueSummary): HomeRow {
  const friends = l.kind === "friends";
  let line: string;
  if (l.status === "open") line = `${l.people} of ${l.teams} seats taken`;
  else if (l.status === "complete") line = leagueFinishLine(l.finish) || "Finished";
  else if (l.status === "cancelled") line = "Closed";
  else line = l.week_label || (friends ? `Week ${l.day}` : `Day ${l.day}`);
  const mine = leagueCrest(l);
  return { key: `league:${l.id}`, tag: friends ? "FRIENDS" : "RANKED", title: l.name, line, crest: mine.name, crestSeat: mine.seat, target: { type: "league", id: l.id }, ...(l.status === "complete" && l.finish?.won ? { won: true } : {}) };
}

/** Your team in a league, for the crest of any row that stands for the league: its name and team id. A hidden or unknown name falls back to the league's. */
export function leagueCrest(l: Pick<LeagueSummary, "name" | "team_name" | "team_id" | "crest_slot" | "name_hidden">): HomeCrest {
  return { name: l.team_name && !l.name_hidden ? l.team_name : l.name, seat: l.team_id ?? l.crest_slot ?? null };
}

/** Your team in a friend lobby: your own team name and your crest slot, the same one the lobby page, the invite and the season draw. */
export function lobbyCrest(l: Pick<SimLobby, "name" | "members" | "crest_slot">): HomeCrest {
  const me = l.members.find((m) => m.is_you);
  return { name: me?.team_name || l.name, seat: l.crest_slot ?? me?.crest_slot ?? me?.team_id ?? null };
}

function lobbyRow(l: SimLobby): HomeRow {
  const mine = lobbyCrest(l);
  return { key: `lobby:${l.code}`, tag: "FRIENDS", title: l.name, line: `${l.seats_filled} of ${l.teams} seats taken`, crest: mine.name, crestSeat: mine.seat, target: { type: "lobby", code: l.code } };
}

/** "Redraft · 12 teams": the same name the saved-game rows have always had (lib/simHubPresets.ts simHubGameName). */
function gameName(g: Pick<SimGameLite, "settings">): string {
  return `${g.settings.mode === "dynasty" ? "Dynasty" : "Redraft"} · ${g.settings.teams ?? 12} teams`;
}

function gameRow(g: SimGameLite): HomeRow {
  return { key: `game:${g.id}`, tag: "SOLO", title: gameName(g), line: simGameLiteLine(g), crest: `${gameName(g)} ${g.seed}`, crestSeat: g.settings.user_slot ?? null, target: { type: "game", id: g.id }, game: g };
}

/**
 * Leagues that count here: the ones you are in, never a pool of The Gauntlet (those have their own page) and never a lobby that already
 * became a league (the league row stands for it). A friend lobby that has not started is a row of its own.
 */
export function homeRows(games: SimGameLite[], s: HomeSources): HomeRow[] {
  const leagues = s.leagues.status === "on" ? s.leagues.data.filter((l) => l.is_member && l.kind !== "gauntlet") : [];
  const made = new Set(leagues.map((l) => l.id));
  const lobbies = s.myLobbies.status === "on" ? s.myLobbies.data.filter((l) => l.is_member && !l.started && !(l.league_id && made.has(l.league_id))) : [];
  const live = leagues.filter((l) => l.status !== "complete" && l.status !== "cancelled");
  const done = leagues.filter((l) => l.status === "complete" || l.status === "cancelled");
  const solo = games.slice().sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
  return [...lobbies.map(lobbyRow), ...live.map(leagueRow), ...solo.map(gameRow), ...done.map(leagueRow)];
}

/** What waits for you, from what the reads already carry: a draft you have not finished, a week you missed, trade offers sent to you and empty starting spots. */
export function homeTurn(games: SimGameLite[], s: HomeSources): HomeTurnItem[] {
  const out: HomeTurnItem[] = [];
  for (const g of games) {
    if (g.status === "drafting") out.push({ key: `pick:${g.id}`, title: gameName(g), line: "Your pick is waiting", button: "Draft", target: { type: "game", id: g.id }, crest: { name: gameName(g), seat: g.settings.user_slot ?? null } });
  }
  if (s.leagues.status === "on") {
    for (const l of s.leagues.data) {
      const n = s.offers[l.id] ?? 0;
      const warn = l.is_member ? awayWarning(s.away[l.id]?.away) : null;
      if (warn) out.push({ key: `away:${l.id}`, title: l.name, line: `${warn.title}. ${warn.short}.`, button: warn.button, target: { type: "here", id: l.id, week: s.away[l.id].week }, crest: leagueCrest(l) });
      if (l.is_member && n > 0) out.push({ key: `trade:${l.id}`, title: l.name, line: n === 1 ? "1 trade offer for you" : `${n} trade offers for you`, button: "Review", target: { type: "trades", id: l.id }, crest: leagueCrest(l) });
      const gaps = s.gaps[l.id] ?? 0;
      if (l.is_member && gaps > 0) out.push({ key: `lineup:${l.id}`, title: l.name, line: gaps === 1 ? "1 starting spot needs a player" : `${gaps} starting spots need a player`, button: "Set lineup", target: { type: "lineup", id: l.id }, crest: leagueCrest(l) });
    }
  }
  return out.slice(0, HOME_TURN_MAX);
}

export function simHomeModel(games: SimGameLite[], s: HomeSources, expanded: boolean): HomeModel {
  const rows = homeRows(games, s);
  return { turn: homeTurn(games, s), tiles: tilesFor(s), rows, shown: expanded ? rows : rows.slice(0, HOME_LIST_SHOWN), hasMore: rows.length > HOME_LIST_SHOWN };
}

// ----------------------------------------------------------------------------------------------------------- reading the sources

/** A read that answers 404, "unavailable" or fails for any reason is a source that is simply not there: no tile, no error, no box. */
export async function readSource<R extends { ok?: boolean; reason?: string }, T>(read: () => Promise<R>, pick: (res: R) => T | null): Promise<SourceState<T>> {
  try {
    const res = await read();
    if (!res || res.ok !== true || leaguesUnavailable(res)) return { status: "off" };
    const data = pick(res);
    return data === null ? { status: "off" } : { status: "on", data };
  } catch {
    return { status: "off" };
  }
}

export interface HomeCalls {
  daily: () => Promise<DailyTodayResponse>;
  gauntlet: () => Promise<GauntletStateResponse>;
  rankedOptions: () => Promise<{ ok?: boolean; reason?: string }>;
  lobbyOptions: () => Promise<{ ok?: boolean; reason?: string }>;
  myLeagues: () => Promise<LeagueListResponse>;
  myLobbies: () => Promise<SimLobbyEnvelope>;
  leagueHome: (id: string) => Promise<LeagueHomeResponse>;
}

/**
 * The home's reads, each one on its own: the page draws whatever has answered, in the order it answers, and a slow or broken one never holds
 * up the rest. `onChange` gets the new sources after each answer.
 */
export function startHomeReads(calls: HomeCalls, onChange: (s: HomeSources) => void): () => void {
  let cancelled = false;
  let sources: HomeSources = EMPTY_SOURCES;
  const put = (patch: Partial<HomeSources>) => {
    if (cancelled) return;
    sources = { ...sources, ...patch };
    onChange(sources);
  };
  void readSource(calls.daily, (r) => (r.ok && r.day ? (r as unknown as DailyToday) : null)).then((daily) => put({ daily }));
  void readSource(calls.gauntlet, (r) => asGauntlet(r)).then((gauntlet) => put({ gauntlet }));
  void readSource(calls.rankedOptions, () => true as const).then((ranked) => put({ ranked }));
  void readSource(calls.lobbyOptions, () => true as const).then((lobbies) => put({ lobbies }));
  void readSource(calls.myLobbies, (r) => r.lobbies ?? []).then((myLobbies) => put({ myLobbies }));
  void readSource(calls.myLeagues, (r) => r.leagues ?? []).then(async (leagues) => {
    put({ leagues });
    if (leagues.status !== "on") {
      put({ detailsDone: true });
      return;
    }
    // Trade offers and lineup gaps sit on the league home: ask for the few friend leagues in play, all at once, and only keep two numbers.
    const playing = leagues.data.filter((l) => l.is_member && l.kind === "friends" && l.status === "playing").slice(0, 4);
    const counts = await Promise.all(
      playing.map(async (l) => {
        try {
          const home = await calls.leagueHome(l.id);
          const week = home.ok ? (home.league as { week?: number } | undefined)?.week ?? 0 : 0;
          return [l.id, home.ok ? home.trades?.incoming ?? 0 : 0, home.ok ? home.you?.lineup_gaps ?? 0 : 0, home.ok ? home.you?.away ?? null : null, week] as const;
        } catch {
          return [l.id, 0, 0, null, 0] as const;
        }
      }),
    );
    put({
      offers: Object.fromEntries(counts.filter(([, n]) => n > 0).map(([id, n]) => [id, n])),
      gaps: Object.fromEntries(counts.filter(([, , g]) => g > 0).map(([id, , g]) => [id, g])),
      away: Object.fromEntries(counts.filter(([, , , a]) => a !== null).map(([id, , , a, week]) => [id, { away: a as LeagueAway, week }])),
      detailsDone: true,
    });
  });
  return () => {
    cancelled = true;
  };
}
