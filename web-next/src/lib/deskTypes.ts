/**
 * The wire shapes The Desk reads, all optional on purpose. Production can run an older server than the app, so every endpoint
 * may 404 and every field may be missing: a missing piece hides that part of the Desk, it is never an error and never a zero.
 *
 * Sources: GET /v1/leagues-glance (leagues, nfl_games, updated_at), GET /v1/desk/moves, POST /v1/desk/moves/done and
 * GET /v1/desk/live (this week's games and scoring events, with a poll hint). App only; the website has its own home.
 */

export interface DeskRecord {
  wins?: number;
  losses?: number;
  ties?: number;
  record_label?: string;
  standing_rank?: number | null;
  team_count?: number;
  playoff_status?: string;
  standings_available?: boolean;
}

export type DeskMatchupResult = 'winning' | 'losing' | 'tied' | null;

export interface DeskMatchup {
  week?: number;
  /** live | final | pregame | between_games | bye | unknown */
  status?: string;
  result?: DeskMatchupResult;
  opponent_name?: string;
  points?: number | null;
  opponent_points?: number | null;
  projected_points?: number | null;
  opponent_projected_points?: number | null;
  next_kickoff_at?: string | null;
}

export interface DeskPlaying {
  player_id: string;
  name: string;
  position?: string;
  team?: string;
  /** live | upcoming */
  status?: string;
  kickoff_at?: string | null;
  points?: number;
}

export interface DeskLeague {
  league_id: string;
  league_name: string;
  team_name?: string;
  record?: DeskRecord | null;
  matchup?: DeskMatchup;
  lineup?: { set?: boolean };
  /** Pro only; already on older servers, so the Desk can show a move before /v1/desk/moves exists. */
  waiver?: { player_id?: string; name?: string; position?: string; team?: string; reason?: string } | null;
  trade?: { headline?: string; partner_team_name?: string; reason?: string } | null;
  action?: { kind?: string; headline?: string; why?: string; route?: string; player_id?: string };
  playing_today?: DeskPlaying[];
  platform?: string;
}

/** The older glance games list (only games your players are in). */
export interface DeskLegacyGame {
  away: string;
  home: string;
  away_score?: number | null;
  home_score?: number | null;
  /** pre | in | post */
  state?: string;
  label?: string | null;
}

export interface DeskGlance {
  ok?: boolean;
  is_premium?: boolean;
  leagues?: DeskLeague[];
  failed_leagues?: Array<{ league_id: string; league_name: string; reason?: string }>;
  upsell?: { title: string; body: string } | null;
  /** Set when the server could not read the saved leagues (then an empty list does not mean no leagues). */
  reason?: string;
  nfl_games?: DeskLegacyGame[];
  updated_at?: string;
}

export interface DeskMove {
  id: string;
  league_id: string;
  league_name: string;
  /** lineup | waiver | trade */
  kind: string;
  action?: string;
  headline: string;
  reason?: string;
  players?: Array<{ player_id: string; name: string; team?: string; position?: string }>;
  deadline?: { at: string; kind?: string } | null;
  /** matchup | waivers | trade_hub */
  route?: string;
  rank?: number | null;
  rank_reason?: string;
  done?: boolean;
}

export interface DeskMoves {
  ok?: boolean;
  /** moves | all_clear | all_done | off_season | no_leagues | unavailable */
  state?: string;
  message?: string | null;
  moves?: DeskMove[];
  open_count?: number;
  done_count?: number;
  missing_leagues?: Array<{ league_id?: string; league_name?: string; reason?: string }>;
  locked_kinds?: string[];
  done_available?: boolean;
  updated_at?: string;
}

export interface DeskGameStarter {
  player_id: string;
  name: string;
  position?: string;
  team?: string;
  leagues?: Array<{ league_id: string; league_name: string }>;
}

export interface DeskGame {
  game_id: string;
  home: string;
  away: string;
  kickoff_at?: string | null;
  /** before | live | halftime | delayed | final */
  state?: string;
  label?: string | null;
  home_score?: number | null;
  away_score?: number | null;
  scores_available?: boolean;
  your_starters?: DeskGameStarter[];
  has_your_starters?: boolean;
}

/** One player in GET /v1/nfl/games/{game_id}/key-players. `points` and `stat_line` are empty before kickoff (names only). */
export interface GameKeyPlayer {
  player_id: string;
  name: string;
  position?: string | null;
  team?: string | null;
  points?: number | null;
  stat_line?: string;
  touchdowns?: number;
}

export interface GameKeyPlayers {
  ok?: boolean;
  game_id: string;
  /** before | live | halftime | delayed | final; null when the server cannot place the game this week. */
  state?: string | null;
  /** performers (real numbers from this game) | watch (names before kickoff) | none (nothing reliable, see reason) */
  mode: 'performers' | 'watch' | 'none';
  /** unknown_game | stats_unavailable | nobody_yet | nothing_to_show */
  reason?: string | null;
  players: GameKeyPlayer[];
  updated_at?: string;
  poll_hint_seconds?: number | null;
}

export interface DeskEvent {
  id: string;
  noticed_at?: string | null;
  player_id: string;
  name?: string | null;
  team?: string | null;
  position?: string | null;
  kind?: string | null;
  headline?: string | null;
  approx?: boolean;
  corrected?: boolean;
  leagues?: Array<{ league_id: string; league_name: string; side: 'mine' | 'opponent'; points?: number | null; effect?: 'helps_you' | 'helps_opponent' | null }>;
}

export interface DeskLive {
  ok?: boolean;
  updated_at?: string;
  /** live | quiet | offseason | no_leagues */
  state?: string;
  message?: string;
  /** Which part of the NFL year the scoreboard is in when state is offseason: preseason | postseason | offseason. */
  phase?: string;
  /** The playoff round in words when phase is postseason. */
  round?: string | null;
  week?: number | null;
  games?: DeskGame[];
  events?: DeskEvent[];
  withdrawn_ids?: string[];
  /** ok | quiet | stats_missing | stats_late | warming_up | unavailable */
  events_state?: string;
  season?: number;
  points_note?: string;
  skipped_leagues?: Array<{ league_id: string; league_name: string; /** imported_league | unavailable | no_roster | no_matchup | timed_out */ reason: string }>;
  data_updated_at?: string | null;
  poll_hint_seconds?: number | null;
}

/** What the Desk keeps on the device between launches. Each part has its own save time; a part that never loaded is null. */
export interface DeskSnapshot {
  glance: DeskGlance | null;
  moves: DeskMoves | null;
  live: DeskLive | null;
  glanceAt: number | null;
  movesAt: number | null;
  liveAt: number | null;
}

export const EMPTY_DESK_SNAPSHOT: DeskSnapshot = { glance: null, moves: null, live: null, glanceAt: null, movesAt: null, liveAt: null };
