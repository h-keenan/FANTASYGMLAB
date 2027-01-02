// Twin file: web-next/src/lib/placeSwitcher.ts and mobile/src/lib/placeSwitcher.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The header switcher's list, pure: one list in two groups. Real leagues ("All your leagues", then each league) and Fantasy Sim ("Fantasy
// Sim home", then your Sim leagues and unfinished solo games). A check marks where you are, a dot marks a league that needs you, using the
// same signals the Sim home draws its "Your turn" part from (homeTurn in simHomePage.ts); no read is made per league. If the Fantasy Sim
// reads are switched off the group is just "Fantasy Sim home"; if the leagues read failed the group says so with Try again (`simFailed`). Real leagues work as before.
import { SWITCHER_SEARCH_FROM } from "./appHeader.ts";
import { leagueInSport, simInSport, sportRowFor, type SportRowOption } from "./headerContext.model.ts";
import { ALL_LEAGUES_TITLE, SIM_HOME_TITLE, placeKey, type Place } from "./headerPlace.ts";
import { EMPTY_SOURCES, homeRows, homeTurn, leagueCrest, readSource, type HomeSources, type SourceState } from "./simHomePage.ts";
import type { SimGameLite } from "./simGame.ts";
import { leaguesUnavailable, type LeagueSummary } from "./simLeagues.ts";

export interface SavedLeagueLite {
  league_id: string;
  league_name: string | null;
  sport?: string | null;
  teams?: number | null;
}

/**
 * A league's record and place as a platform already holds them (the site's saved Your leagues snapshot, the app's leagues glance):
 * `record` "7-3", `place` "2nd of 12". Either may be missing; with neither the row keeps its old line. Never read from the network here.
 */
export interface SwitcherStanding {
  record: string | null;
  place: string | null;
}

/** "7-3, 2nd of 12", "7-3" or "2nd of 12"; null when nothing is known (the row then keeps its "12 teams" line). */
export function switcherStandingLine(s: SwitcherStanding | null | undefined): string | null {
  if (!s) return null;
  return [s.record, s.place].filter(Boolean).join(", ") || null;
}

/** `seat` is a Sim team's fixed seat (its team id or lobby crest slot): with it the crest has the colour of that team everywhere; `seed` is then the team's name (the letters). */
export type SwitcherCrest = { kind: "league" | "sim" | "all" | "simHome"; seed: string; seat?: string | number | null };

export interface SwitcherRow {
  key: string;
  place: Place;
  title: string;
  line: string | null;
  crest: SwitcherCrest;
  current: boolean;
  /** The league needs you (a draft pick or trade offers waiting). */
  dot: boolean;
}

export interface SwitcherModel {
  sports: SportRowOption[] | null;
  real: SwitcherRow[];
  sim: SwitcherRow[];
  showSearch: boolean;
  /** A search was typed and nothing matched. */
  noMatch: boolean;
  /** How many real leagues there are (the search box says "Search 7 leagues"). */
  leagueCount: number;
  /** Your Fantasy Sim leagues could not be read (not "switched off"): the list says so and offers Try again. */
  simFailed: boolean;
}

// ---------------------------------------------------------------------------------------------------------------------------- the reads

export interface SwitcherSources {
  leagues: SourceState<LeagueSummary[]>;
  games: SourceState<SimGameLite[]>;
  /** The Fantasy Sim leagues read failed (a lost connection or a server error), as opposed to the feature being off or not there. */
  leaguesFailed: boolean;
  /** League id to the trade offers waiting: only what the Sim home already read (lib/simSignals), never a read of its own. */
  offers: Record<string, number>;
}

export const EMPTY_SWITCHER_SOURCES: SwitcherSources = { leagues: { status: "pending" }, games: { status: "pending" }, leaguesFailed: false, offers: {} };

export interface SwitcherCalls {
  myLeagues: () => Promise<{ ok?: boolean; reason?: string; leagues?: LeagueSummary[] }>;
  games: () => Promise<{ ok?: boolean; reason?: string; games?: SimGameLite[] }>;
}

/** Two list reads in all (your Sim leagues, your solo games), each on its own: a failed one is simply "off", and the other still shows. */
export function startSwitcherReads(calls: SwitcherCalls, onChange: (s: SwitcherSources) => void, offers: () => Record<string, number> = () => ({})): () => void {
  let cancelled = false;
  let sources: SwitcherSources = { ...EMPTY_SWITCHER_SOURCES, offers: offers() };
  const put = (patch: Partial<SwitcherSources>) => {
    if (cancelled) return;
    sources = { ...sources, ...patch, offers: offers() };
    onChange(sources);
  };
  let leaguesFailed = false;
  const readLeagues = async () => {
    try {
      const res = await calls.myLeagues();
      leaguesFailed = !res || (res.ok !== true && !leaguesUnavailable(res));
      return res;
    } catch (e) {
      leaguesFailed = (e as { status?: number } | null)?.status !== 404; // a 404 is the feature being off; anything else is a failed read
      throw e;
    }
  };
  void readSource(readLeagues, (r) => r.leagues ?? []).then((leagues) => put({ leagues, leaguesFailed }));
  void readSource(calls.games, (r) => r.games ?? []).then((games) => put({ games }));
  return () => {
    cancelled = true;
  };
}

function homeSourcesOf(s: SwitcherSources): HomeSources {
  return { ...EMPTY_SOURCES, leagues: s.leagues, myLobbies: { status: "off" }, offers: s.offers };
}

/** The shared Sim league with this id, as far as the read has answered (its name and kind for the header button). */
export function simLeagueInfo(s: SwitcherSources, id: string): { name: string; kind: "friends" | "ranked" | "real"; crest: { name: string; seat: string | number | null } } | null {
  if (s.leagues.status !== "on") return null;
  const l = s.leagues.data.find((x) => x.id === id);
  return l ? { name: l.name, kind: l.real ? "real" : l.kind === "friends" ? "friends" : "ranked", crest: leagueCrest(l) } : null;
}

// ----------------------------------------------------------------------------------------------------------------------------- the list

const norm = (s: string) => s.trim().toLowerCase();
const lowerFirst = (s: string) => (s ? s[0]!.toLowerCase() + s.slice(1) : s);

export interface SwitcherInput {
  place: Place;
  leagues: readonly SavedLeagueLite[];
  sources: SwitcherSources;
  query: string;
  /** The sport chosen in the sport row (football when never chosen). */
  sport: string | null;
  /** The current real league's second line ("Dynasty, 12 teams"). */
  currentLine?: string | null;
  /** League id to its record and place, only where that is already loaded or cached: a row with one shows it instead of "12 teams". */
  standings?: Readonly<Record<string, SwitcherStanding>>;
}

export function buildSwitcher(input: SwitcherInput): SwitcherModel {
  const { place, sources } = input;
  const q = norm(input.query);
  const matches = (title: string) => !q || norm(title).includes(q);
  const currentKey = placeKey(place);
  const row = (r: Omit<SwitcherRow, "current" | "dot"> & { dot?: boolean }): SwitcherRow => ({ ...r, dot: r.dot ?? false, current: placeKey(r.place) === currentKey });

  // Real leagues.
  const inSport = input.leagues.filter((l) => leagueInSport(l.sport, input.sport));
  const leagueRows = inSport
    .filter((l) => matches(l.league_name || l.league_id))
    .map((l) => {
      const name = l.league_name || l.league_id;
      const isCurrent = place.kind === "league" && place.leagueId === l.league_id;
      const teamsLine = l.teams ? `${l.teams} teams` : null;
      return row({
        key: `league:${l.league_id}`,
        place: { kind: "league", leagueId: l.league_id, leagueName: name },
        title: name,
        line: switcherStandingLine(input.standings?.[l.league_id]) ?? (isCurrent ? input.currentLine ?? teamsLine : teamsLine),
        crest: { kind: "league", seed: l.league_id },
      });
    });
  // The league you are in is listed even before the saved list resolves it.
  if (place.kind === "league" && !q && !leagueRows.some((r) => r.place.kind === "league" && r.place.leagueId === place.leagueId)) {
    leagueRows.unshift(row({ key: `league:${place.leagueId}`, place, title: place.leagueName, line: switcherStandingLine(input.standings?.[place.leagueId]) ?? input.currentLine ?? null, crest: { kind: "league", seed: place.leagueId } }));
  }
  const real: SwitcherRow[] = [row({ key: "all", place: { kind: "all" }, title: ALL_LEAGUES_TITLE, line: "Overview of every league", crest: { kind: "all", seed: "all" } }), ...leagueRows];

  // Fantasy Sim.
  const sim: SwitcherRow[] = [];
  if (simInSport(input.sport)) {
    sim.push(row({ key: "sim", place: { kind: "simHome", page: "home" }, title: SIM_HOME_TITLE, line: "Daily, friends and solo", crest: { kind: "simHome", seed: "sim" } }));
    const home = homeSourcesOf(sources);
    const games = sources.games.status === "on" ? sources.games.data : [];
    const needs = new Set(homeTurn(games, home).map((t) => (t.target.type === "game" ? `game:${t.target.id}` : t.target.type === "trades" || t.target.type === "lineup" || t.target.type === "league" ? `league:${t.target.id}` : "")));
    const leagueById = new Map((sources.leagues.status === "on" ? sources.leagues.data : []).map((l) => [l.id, l] as const));
    for (const r of homeRows(games, home)) {
      if (!matches(r.title)) continue;
      if (r.target.type === "league") {
        const l = leagueById.get(r.target.id);
        if (!l || l.status === "complete" || l.status === "cancelled") continue;
        sim.push(
          row({
            key: r.key,
            place: { kind: "simLeague", id: r.target.id, section: "home" },
            title: r.title,
            line: `${r.tag === "FRIENDS" ? "Friends" : "Ranked"}, ${lowerFirst(r.line)}`,
            crest: { kind: "sim", seed: r.crest, seat: r.crestSeat },
            dot: needs.has(`league:${r.target.id}`),
          }),
        );
      } else if (r.target.type === "game" && r.game && r.game.status !== "complete") {
        sim.push(row({ key: r.key, place: { kind: "solo", gameId: r.target.id }, title: r.title, line: r.line, crest: { kind: "sim", seed: r.crest, seat: r.crestSeat }, dot: needs.has(`game:${r.target.id}`) }));
      }
    }
  }
  const searchedRows = leagueRows.length + sim.length - (sim.length ? 1 : 0);
  return {
    sports: sportRowFor(input.sport),
    real,
    sim,
    showSearch: inSport.length >= SWITCHER_SEARCH_FROM,
    noMatch: q !== "" && searchedRows === 0,
    leagueCount: inSport.length,
    simFailed: sources.leaguesFailed && simInSport(input.sport),
  };
}
