import { NFL_TEAMS, teamNickname } from "./onboardingFlow.ts";
import { canonicalTeamCode } from "./teamBlockColors.ts";
import { keyPlayersGameId, sameGame, type DeskGameView } from "./deskView.ts";

/**
 * Where an NFL game lives on the website: /nfl-games/<id>. The id is the server's own (`2026_17_NE_BUF`, season, week, away, home) when
 * the Desk feed gave one, else the pairing alone ("NE-BUF", away then home), which is all Today's score strip knows. Either is enough
 * to open the page: it finds the game in the week's feed by its two teams, and only a real server id can ask for the key players.
 */
export const NFL_GAMES_PATH = "/nfl-games";

export interface GameRef {
  /** The server's game id, or null when the link only names the two teams. */
  id: string | null;
  away: string;
  home: string;
}

const SERVER_ID = /^\d{4}_\d{2}_([A-Z0-9]+)_([A-Z0-9]+)$/;
const PAIR = /^([A-Za-z0-9]{2,4})-([A-Za-z0-9]{2,4})$/;

/** The link for a game, from its teams (away at home) and the server id when there is one. */
export function gameHref(game: { id?: string | null; away: string; home: string }): string {
  const real = keyPlayersGameId(game.id);
  const segment = real ?? `${game.away.trim().toUpperCase()}-${game.home.trim().toUpperCase()}`;
  return `${NFL_GAMES_PATH}/${encodeURIComponent(segment)}`;
}

/** What a game link's last segment names; null for anything that is neither a server id nor a pairing. */
export function parseGameRef(raw: string | null | undefined): GameRef | null {
  if (!raw) return null;
  let value = raw;
  try {
    value = decodeURIComponent(raw);
  } catch {
    return null;
  }
  const real = SERVER_ID.exec(value);
  if (real) return { id: value, away: real[1]!, home: real[2]! };
  const pair = PAIR.exec(value);
  if (pair) return { id: null, away: pair[1]!.toUpperCase(), home: pair[2]!.toUpperCase() };
  return null;
}

/** The game a link names, among this week's games (matched by its teams, because feeds disagree on ids and on "JAC" and "JAX"). */
export function findGameView(views: readonly DeskGameView[], ref: GameRef): DeskGameView | null {
  return views.find((v) => v.id === ref.id) ?? views.find((v) => sameGame(v, ref)) ?? null;
}

/** "Bills" for BUF; the code itself for a team we have no name for. */
export function nflTeamName(code: string): string {
  const key = canonicalTeamCode(code);
  const team = NFL_TEAMS.find((t) => canonicalTeamCode(t.code) === key);
  return team ? teamNickname(team) : code;
}

export interface GameSection {
  key: "live" | "upcoming" | "final";
  title: string;
  games: DeskGameView[];
}

/** The week's games in three plain groups, live first, then coming up, then finished; an empty group is left out. */
export function gameSections(views: readonly DeskGameView[]): GameSection[] {
  const live = views.filter((v) => v.live);
  const final = views.filter((v) => v.final && !v.live);
  const upcoming = views.filter((v) => !v.live && !v.final);
  return [
    { key: "live" as const, title: "Live now", games: live },
    { key: "upcoming" as const, title: "Coming up", games: upcoming },
    { key: "final" as const, title: "Final", games: final },
  ].filter((s) => s.games.length > 0);
}

/** The sentence under the title when there is nothing to list (the server's own words for the off season, else a plain line). */
export function emptyGamesCopy(message: string | null | undefined): { title: string; subtitle: string } {
  return { title: "No games to show right now", subtitle: message?.trim() || "Games show up here once the week's schedule is out." };
}
