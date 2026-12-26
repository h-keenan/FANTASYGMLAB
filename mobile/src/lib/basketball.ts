/**
 * Basketball weekly picks: response types and a small client for /v1/basketball/*.
 * Pure and import-free so it runs under node:test and vitest; the caller passes its own
 * authorized `request`. Byte-identical twin of mobile/src/lib/basketball.ts.
 * v1 is a personal weekly score: no opponents, no projections. Every count (squad size,
 * games per week, teams) is whatever the server sends; nothing here assumes one.
 */

export type BasketballMode = "beginner" | "advanced";
/** "no_pick": the player has games but no pick yet. "no_game": no playable game this week. */
export type BasketballPickState = "open" | "locked" | "voided" | "settled" | "no_pick" | "no_game";
export type BasketballAvailability = "available" | "questionable" | "out";
export type BasketballPickSource = "auto" | "user";

export interface BasketballNotAvailable {
  ok: false;
  reason: "not_available";
}

export interface BasketballFailure {
  ok: false;
  code: string;
  reason: string;
  error: string;
}

export interface BasketballGame {
  game_id: string;
  tip_utc: string | null;
  status: string;
  home_team_id: string;
  away_team_id: string;
  opponent_team_id: string;
  is_home: boolean;
  /** Not started and still scheduled: a pick may move onto it. */
  can_pick: boolean;
}

export interface BasketballPick {
  player_id: string;
  name: string;
  team_id: string;
  pos: string;
  availability: BasketballAvailability;
  state: BasketballPickState;
  can_change: boolean;
  game: BasketballGame | null;
  /** The picked game's tip-off: the moment this pick locks. */
  lock_utc: string | null;
  locks_in_seconds: number | null;
  source: BasketballPickSource | null;
  /** The user tapped "keep our pick" on an automatic pick. */
  confirmed: boolean;
  reason_code: string;
  reason_text: string;
  void_reason: string;
  reopened: boolean;
  points: number | null;
  options: BasketballGame[];
}

export interface BasketballPeriod {
  period_id: string;
  label: string;
  kind: "week" | "skip";
  start_utc: string;
  end_utc: string;
}

export interface BasketballWeek {
  ok: true;
  /** "no_season" when no week exists yet (picks is then empty). */
  reason: "" | "no_season";
  season?: string;
  mode?: BasketballMode;
  now_utc?: string;
  squad_size?: number | null;
  scoring_version?: string;
  period?: BasketballPeriod;
  week_score?: number;
  picks: BasketballPick[];
}

export interface BasketballPickResult {
  ok: true;
  reason: "";
  action: "change" | "keep";
  pick: BasketballPick;
}

export interface BasketballSquadPlayer {
  player_id: string;
  name: string;
  team_id: string;
  pos: string;
  availability: BasketballAvailability;
}

export interface BasketballSquad {
  ok: true;
  reason: "" | "no_season";
  season?: string;
  mode?: BasketballMode;
  squad_size?: number | null;
  max_per_team?: number | null;
  player_ids: string[];
  players: BasketballSquadPlayer[];
}

export type BasketballResponse<T> = T | BasketballNotAvailable | BasketballFailure;

export const BASKETBALL_PATHS = {
  week: "/v1/basketball/week",
  pick: "/v1/basketball/pick",
  squad: "/v1/basketball/squad",
} as const;

export interface BasketballRequestInit {
  method?: "GET" | "POST" | "PUT";
  jsonBody?: unknown;
}

export type BasketballRequest = <T>(path: string, init?: BasketballRequestInit) => Promise<T>;

export function createBasketballClient(request: BasketballRequest) {
  return {
    getWeek: () => request<BasketballResponse<BasketballWeek>>(BASKETBALL_PATHS.week),
    changePick: (playerId: string, gameId: string) =>
      request<BasketballResponse<BasketballPickResult>>(BASKETBALL_PATHS.pick, {
        method: "POST",
        jsonBody: { player_id: playerId, game_id: gameId, action: "change" },
      }),
    keepPick: (playerId: string) =>
      request<BasketballResponse<BasketballPickResult>>(BASKETBALL_PATHS.pick, {
        method: "POST",
        jsonBody: { player_id: playerId, action: "keep" },
      }),
    getSquad: () => request<BasketballResponse<BasketballSquad>>(BASKETBALL_PATHS.squad),
    saveSquad: (playerIds: string[]) =>
      request<BasketballResponse<BasketballSquad>>(BASKETBALL_PATHS.squad, {
        method: "PUT",
        jsonBody: { player_ids: playerIds },
      }),
  };
}

/** The flag is off: the server answered the standard not-available body. */
export function isBasketballUnavailable(body: unknown): body is BasketballNotAvailable {
  return !!body && typeof body === "object" && (body as { ok?: unknown }).ok === false && (body as { reason?: unknown }).reason === "not_available";
}

export function isBasketballFailure(body: unknown): body is BasketballFailure {
  return !!body && typeof body === "object" && (body as { ok?: unknown }).ok === false && typeof (body as { code?: unknown }).code === "string";
}

/** A successful body of either shape: narrows away the unavailable and failure answers. */
export function basketballData<T extends { ok: true }>(body: BasketballResponse<T>): T | null {
  return body && (body as { ok?: unknown }).ok === true ? (body as T) : null;
}

/** The pick is shown as locked (or finished) and cannot be changed. */
export function basketballPickIsFinal(pick: Pick<BasketballPick, "state">): boolean {
  return pick.state === "locked" || pick.state === "settled";
}
